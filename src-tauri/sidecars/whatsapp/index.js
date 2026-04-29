// Wraps Baileys (WhatsApp Web reverse-engineered protocol) behind a small
// localhost HTTP API that the Tauri main process calls.

const express = require('express')
const path = require('path')
const fs = require('fs')
const os = require('os')
const nodeCrypto = require('crypto')

// pkg's embedded Node runtime may not expose Web Crypto by default.
if (!globalThis.crypto && nodeCrypto.webcrypto) {
  globalThis.crypto = nodeCrypto.webcrypto
}

let makeWASocket
let useMultiFileAuthState
let fetchLatestBaileysVersion
let DisconnectReason

async function ensureBaileysLoaded() {
  if (makeWASocket) return
  const mod = await import('@whiskeysockets/baileys')
  makeWASocket = mod.default
  useMultiFileAuthState = mod.useMultiFileAuthState
  fetchLatestBaileysVersion = mod.fetchLatestBaileysVersion
  DisconnectReason = mod.DisconnectReason
}

const PORT = parseInt(process.env.PORT || '51234', 10)
const AUTH_DIR =
  process.env.WHATSAPP_AUTH_DIR ||
  path.join(os.homedir(), '.agentcanvas', 'whatsapp')

fs.mkdirSync(AUTH_DIR, { recursive: true })

let sock = null
let currentQR = null
let connectedUser = null
const inbox = [] // {jid, fromMe, text, timestamp, messageId, pushName}
// Message IDs the sidecar itself sent. We exclude them from the inbox feed so
// the bot doesn't read its own replies and loop forever.
const sentByUs = new Set()

async function start() {
  await ensureBaileysLoaded()
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
  const { version } = await fetchLatestBaileysVersion()

  sock = makeWASocket({
    auth: state,
    version,
    printQRInTerminal: false,
    syncFullHistory: false,
  })

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', (update) => {
    const { qr, connection, lastDisconnect } = update
    if (qr) {
      currentQR = qr
      console.log(`[whatsapp] QR ready (length=${qr.length})`)
    }
    if (connection === 'open') {
      currentQR = null
      connectedUser = sock.user
      console.log(`[whatsapp] connected as ${sock.user?.id || 'unknown'}`)
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      const wasConnected = !!connectedUser
      connectedUser = null
      console.log(
        `[whatsapp] disconnected (code=${code}, prevConnected=${wasConnected})`,
      )
      if (code !== DisconnectReason.loggedOut && code !== 401) {
        // transient — try again
        setTimeout(() => start().catch((e) => console.error(e)), 3000)
      }
    }
  })

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return
    for (const m of messages) {
      const text =
        m.message?.conversation ||
        m.message?.extendedTextMessage?.text ||
        m.message?.imageMessage?.caption ||
        ''
      if (!text) continue
      inbox.push({
        jid: m.key.remoteJid,
        fromMe: m.key.fromMe || false,
        text,
        timestamp: m.messageTimestamp
          ? Number(m.messageTimestamp) * 1000
          : Date.now(),
        messageId: m.key.id,
        pushName: m.pushName || '',
      })
      if (inbox.length > 1000) inbox.splice(0, inbox.length - 1000)
    }
  })
}

async function logout() {
  if (sock) {
    try {
      await sock.logout()
    } catch {}
    sock = null
  }
  try {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true })
    fs.mkdirSync(AUTH_DIR, { recursive: true })
  } catch {}
  connectedUser = null
  currentQR = null
}

const app = express()
app.use(express.json({ limit: '2mb' }))

app.get('/status', (_req, res) => {
  res.json({
    connected: !!connectedUser,
    user: connectedUser
      ? { id: connectedUser.id, name: connectedUser.name || '' }
      : null,
    qrPending: !!currentQR,
    inboxSize: inbox.length,
  })
})

app.get('/qr', (_req, res) => {
  if (!currentQR) return res.status(404).json({ error: 'no QR pending' })
  res.json({ qr: currentQR })
})

app.post('/login', async (_req, res) => {
  if (connectedUser) return res.json({ state: 'connected' })
  if (!sock) {
    try {
      await start()
    } catch (e) {
      return res.status(500).json({ error: e.message })
    }
  }
  res.json({
    state: 'pending',
    message: 'Poll GET /qr until you have a code, then scan it.',
  })
})

app.post('/logout', async (_req, res) => {
  await logout()
  res.json({ ok: true })
})

app.post('/send', async (req, res) => {
  if (!sock || !connectedUser) {
    return res.status(409).json({ error: 'not connected — POST /login first' })
  }
  const { jid, text } = req.body || {}
  if (!jid || !text) {
    return res.status(400).json({ error: 'jid and text required' })
  }
  try {
    const result = await sock.sendMessage(jid, { text })
    if (result?.key?.id) {
      sentByUs.add(result.key.id)
      // Cap the set so it doesn't grow unbounded over a long session.
      if (sentByUs.size > 5000) {
        const arr = Array.from(sentByUs)
        sentByUs.clear()
        for (const id of arr.slice(-2500)) sentByUs.add(id)
      }
    }
    res.json({
      messageId: result.key.id,
      jid: result.key.remoteJid,
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.get('/messages/inbox', (req, res) => {
  // Default policy: return only messages YOU typed (fromMe=true), but ALWAYS
  // exclude messages the sidecar itself sent — otherwise the bot reads its own
  // replies and loops. Use ?includeFromOthers=true to also see incoming
  // messages from other people.
  const since = parseInt(req.query.since || '0', 10)
  const limit = Math.min(parseInt(req.query.limit || '50', 10), 200)
  const onlyJid = req.query.jid || null
  const includeFromOthers =
    req.query.includeFromOthers === 'true' || req.query.includeFromOthers === '1'
  const filtered = inbox
    .filter((m) => m.timestamp >= since)
    .filter((m) => !sentByUs.has(m.messageId))
    .filter((m) => includeFromOthers || m.fromMe)
    .filter((m) => !onlyJid || m.jid === onlyJid)
    .slice(-limit)
  res.json({ messages: filtered })
})

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[whatsapp-sidecar] listening on http://127.0.0.1:${PORT}`)
  console.log(`[whatsapp-sidecar] auth dir: ${AUTH_DIR}`)
  start().catch((e) => console.error('[whatsapp-sidecar] start failed:', e))
})

process.on('SIGINT', async () => {
  console.log('[whatsapp-sidecar] shutting down...')
  if (sock) {
    try {
      await sock.end()
    } catch {}
  }
  process.exit(0)
})
