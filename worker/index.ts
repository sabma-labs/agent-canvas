import type {
  GoogleStatus,
  GmailMessageMeta,
  GmailMessage,
  CalendarEvent,
} from '../src/apiTypes'

export interface Env {
  OPENAI_API_KEY: string
  ANTHROPIC_API_KEY: string
  DEEPSEEK_API_KEY: string
  GEMINI_API_KEY: string
  WORKSHOP_TOKENS: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  APP_URL: string
  USAGE_KV: KVNamespace
}

interface AnthropicResponse {
  content?: Array<{ text?: string }>
  usage?: { input_tokens?: number; output_tokens?: number }
}

interface OpenAIResponse {
  choices?: Array<{ message?: { content?: string } }>
  usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number }
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  usageMetadata?: {
    totalTokenCount?: number
    promptTokenCount?: number
    candidatesTokenCount?: number
  }
}

interface GoogleTokenResponse {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  scope?: string
}

interface GmailHeader {
  name: string
  value: string
}

interface GmailPayload {
  mimeType?: string
  headers?: GmailHeader[]
  parts?: GmailPayload[]
  body?: { data?: string }
}

interface GmailMessageRaw {
  id?: string
  threadId?: string
  snippet?: string
  labelIds?: string[]
  payload?: GmailPayload
}

interface GmailListResponse {
  messages?: Array<{ id: string }>
}

interface GmailDraftResponse {
  id?: string
  message?: { id?: string; threadId?: string }
}

interface GmailLabel {
  id?: string
  name?: string
  type?: string
}

interface GmailLabelsResponse {
  labels?: GmailLabel[]
}

interface CalendarEventRaw {
  id?: string
  summary?: string
  start?: unknown
  end?: unknown
  htmlLink?: string
  status?: string
}

interface CalendarListResponse {
  items?: CalendarEventRaw[]
}

const MODEL_PRICES: Record<string, number> = {
  'gpt-4o-mini': 0.3,
  'gpt-4o': 5.0,
  'claude-haiku-4-5': 1.0,
  'claude-sonnet-4-6': 5.0,
  'deepseek-v4-flash': 0.28,
  'deepseek-v4-pro': 0.87,
  'deepseek-chat': 0.28,
  'deepseek-reasoner': 0.28,
  'gemini-1.5-flash': 0.2,
  'gemini-1.5-pro': 3.5,
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Workshop-Token',
}

const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/calendar.events',
  'openid',
  'email',
].join(' ')

interface GoogleTokenBundle {
  access_token: string
  refresh_token: string
  expires_at: number
  email: string
  scopes: string
}

function jsonResp(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  })
}

function errResp(msg: string, status: number): Response {
  return jsonResp({ error: msg }, status)
}

function parseWorkshopTokens(env: Env): Record<string, { budget: number }> {
  try {
    return JSON.parse(env.WORKSHOP_TOKENS || '{}')
  } catch {
    return {}
  }
}

function getToken(req: Request): string {
  return req.headers.get('X-Workshop-Token') || ''
}

function requireToken(req: Request, env: Env): string | Response {
  const token = getToken(req)
  const tokens = parseWorkshopTokens(env)
  if (!token || !tokens[token]) return errResp('Invalid workshop token', 401)
  return token
}

async function handleLLM(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const token = t
  const tokens = parseWorkshopTokens(env)
  const tokenInfo = tokens[token]

  const spent = parseFloat((await env.USAGE_KV.get(`spent:${token}`)) || '0')
  if (spent >= tokenInfo.budget) return errResp(`Budget exceeded ($${tokenInfo.budget})`, 429)

  const body = (await req.json()) as { model: string; system: string; user: string }
  const isClaude = body.model.startsWith('claude')
  const isDeepSeek = body.model.startsWith('deepseek')
  const isGemini = body.model.startsWith('gemini')

  let upstream: Response
  if (isClaude) {
    upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: body.model,
        max_tokens: 1024,
        system: body.system,
        messages: [{ role: 'user', content: body.user }],
      }),
    })
  } else if (isDeepSeek) {
    if (!env.DEEPSEEK_API_KEY) return errResp('DeepSeek key not configured on proxy', 500)
    upstream = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: body.model,
        messages: [
          { role: 'system', content: body.system },
          { role: 'user', content: body.user },
        ],
      }),
    })
  } else if (isGemini) {
    if (!env.GEMINI_API_KEY) return errResp('Gemini key not configured on proxy', 500)
    upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(body.model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: body.system }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: body.user }],
            },
          ],
        }),
      },
    )
  } else {
    upstream = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: body.model,
        messages: [
          { role: 'system', content: body.system },
          { role: 'user', content: body.user },
        ],
      }),
    })
  }

  if (!upstream.ok) {
    const e = await upstream.text()
    return errResp(e.slice(0, 500), upstream.status)
  }

  let text = ''
  let toks = 0
  if (isClaude) {
    const data = (await upstream.json()) as AnthropicResponse
    text = data.content?.[0]?.text || ''
    toks = (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0)
  } else if (isGemini) {
    const data = (await upstream.json()) as GeminiResponse
    text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || ''
    toks =
      data.usageMetadata?.totalTokenCount ||
      (data.usageMetadata?.promptTokenCount || 0) +
        (data.usageMetadata?.candidatesTokenCount || 0)
  } else {
    const data = (await upstream.json()) as OpenAIResponse
    text = data.choices?.[0]?.message?.content || ''
    toks =
      data.usage?.total_tokens ||
      (data.usage?.prompt_tokens || 0) + (data.usage?.completion_tokens || 0)
  }

  const price = MODEL_PRICES[body.model] ?? 1.0
  const cost = (toks / 1_000_000) * price
  await env.USAGE_KV.put(`spent:${token}`, (spent + cost).toString())

  return jsonResp({
    text,
    tokens: toks,
    cost,
    budgetRemaining: tokenInfo.budget - spent - cost,
  })
}

function appRedirect(env: Env, status: 'success' | 'error', detail = ''): Response {
  const base = env.APP_URL || ''
  const frag = `google=${status}${detail ? `&detail=${encodeURIComponent(detail)}` : ''}`
  return Response.redirect(`${base}#${frag}`, 302)
}

async function handleOAuthStart(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url)
  const token = url.searchParams.get('token') || ''
  const tokens = parseWorkshopTokens(env)
  if (!token || !tokens[token]) return errResp('Invalid workshop token', 401)

  const redirectUri = `${url.origin}/oauth/google/callback`
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  auth.searchParams.set('client_id', env.GOOGLE_CLIENT_ID)
  auth.searchParams.set('redirect_uri', redirectUri)
  auth.searchParams.set('response_type', 'code')
  auth.searchParams.set('scope', GOOGLE_SCOPES)
  auth.searchParams.set('access_type', 'offline')
  auth.searchParams.set('prompt', 'consent')
  auth.searchParams.set('state', token)
  return Response.redirect(auth.toString(), 302)
}

async function handleOAuthCallback(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url)
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const error = url.searchParams.get('error')
  if (error) return appRedirect(env, 'error', error)
  if (!code || !state) return appRedirect(env, 'error', 'missing code/state')

  const tokens = parseWorkshopTokens(env)
  if (!tokens[state]) return appRedirect(env, 'error', 'invalid state')

  const redirectUri = `${url.origin}/oauth/google/callback`
  const tokRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }).toString(),
  })
  if (!tokRes.ok) {
    const e = await tokRes.text()
    return appRedirect(env, 'error', `token exchange: ${e.slice(0, 120)}`)
  }
  const td = (await tokRes.json()) as GoogleTokenResponse

  let email = ''
  try {
    const ui = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${td.access_token}` },
    })
    if (ui.ok) email = ((await ui.json()) as { email?: string }).email || ''
  } catch {}

  const bundle: GoogleTokenBundle = {
    access_token: td.access_token || '',
    refresh_token: td.refresh_token || '',
    expires_at: Date.now() + Math.max(0, (td.expires_in || 3600) - 60) * 1000,
    email,
    scopes: td.scope || GOOGLE_SCOPES,
  }
  await env.USAGE_KV.put(`google:${state}`, JSON.stringify(bundle))
  return appRedirect(env, 'success')
}

async function handleGoogleStatus(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const raw = await env.USAGE_KV.get(`google:${t}`)
  if (!raw) return jsonResp({ connected: false } satisfies GoogleStatus)
  const b: GoogleTokenBundle = JSON.parse(raw)
  return jsonResp({ connected: true, email: b.email, scopes: b.scopes } satisfies GoogleStatus)
}

async function handleGoogleDisconnect(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const raw = await env.USAGE_KV.get(`google:${t}`)
  if (raw) {
    try {
      const b: GoogleTokenBundle = JSON.parse(raw)
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(b.refresh_token)}`, {
        method: 'POST',
      })
    } catch {}
  }
  await env.USAGE_KV.delete(`google:${t}`)
  return jsonResp({ ok: true })
}

async function getAccessToken(token: string, env: Env): Promise<string> {
  const raw = await env.USAGE_KV.get(`google:${token}`)
  if (!raw) throw new Error('Google not connected')
  const b: GoogleTokenBundle = JSON.parse(raw)
  if (Date.now() < b.expires_at) return b.access_token

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: b.refresh_token,
      grant_type: 'refresh_token',
    }).toString(),
  })
  if (!res.ok) throw new Error(`token refresh failed: ${(await res.text()).slice(0, 200)}`)
  const td = (await res.json()) as GoogleTokenResponse
  b.access_token = td.access_token || b.access_token
  b.expires_at = Date.now() + Math.max(0, (td.expires_in || 3600) - 60) * 1000
  if (td.refresh_token) b.refresh_token = td.refresh_token
  await env.USAGE_KV.put(`google:${token}`, JSON.stringify(b))
  return b.access_token
}

async function googleFetch(
  token: string,
  env: Env,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const at = await getAccessToken(token, env)
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${at}`)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return fetch(url, { ...init, headers })
}

function decodeBase64Url(data: string): string {
  if (!data) return ''
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/')
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
  try {
    const bin = atob(padded)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new TextDecoder('utf-8').decode(bytes)
  } catch {
    return ''
  }
}

function extractText(payload?: GmailPayload | null): string {
  if (!payload) return ''
  if (payload.parts) {
    for (const p of payload.parts) if (p.mimeType === 'text/plain' && p.body?.data) return decodeBase64Url(p.body.data)
    for (const p of payload.parts) {
      const t = extractText(p)
      if (t) return t
    }
  }
  if (payload.body?.data && (payload.mimeType === 'text/plain' || payload.mimeType === 'text/html'))
    return decodeBase64Url(payload.body.data)
  return ''
}

function b64urlEncode(s: string): string {
  const utf8 = new TextEncoder().encode(s)
  let bin = ''
  for (const b of utf8) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function headerMap(headers?: GmailHeader[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const h of headers || []) out[h.name] = h.value
  return out
}

async function handleGmailSearch(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const body = (await req.json()) as { query?: string; maxResults?: number }
  const q = body.query || ''
  const max = Math.max(1, Math.min(body.maxResults || 10, 50))
  try {
    const u = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages')
    u.searchParams.set('q', q)
    u.searchParams.set('maxResults', String(max))
    const r = await googleFetch(t, env, u.toString())
    if (!r.ok) return errResp((await r.text()).slice(0, 300), r.status)
    const data = (await r.json()) as GmailListResponse
    const ids = (data.messages || []).map((m) => m.id)
    const messages: GmailMessageMeta[] = []
    await Promise.all(
      ids.map(async (id: string) => {
        const m = await googleFetch(
          t,
          env,
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
        )
        if (!m.ok) return
        const md = (await m.json()) as GmailMessageRaw
        const h = headerMap(md.payload?.headers)
        messages.push({
          id,
          threadId: md.threadId || '',
          from: h.From || '',
          subject: h.Subject || '',
          date: h.Date || '',
          snippet: md.snippet || '',
          labelIds: md.labelIds || [],
        })
      }),
    )
    return jsonResp({ messages })
  } catch (e) {
    return errResp((e as Error).message, 500)
  }
}

async function handleGmailGet(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const body = (await req.json()) as { messageId: string }
  if (!body.messageId) return errResp('messageId required', 400)
  try {
    const r = await googleFetch(
      t,
      env,
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${body.messageId}?format=full`,
    )
    if (!r.ok) return errResp((await r.text()).slice(0, 300), r.status)
    const md = (await r.json()) as GmailMessageRaw
    const h = headerMap(md.payload?.headers)
    const out: GmailMessage = {
      id: md.id || '',
      threadId: md.threadId || '',
      from: h.From || '',
      to: h.To || '',
      subject: h.Subject || '',
      date: h.Date || '',
      body: extractText(md.payload),
      snippet: md.snippet || '',
      labelIds: md.labelIds || [],
      messageIdHeader: h['Message-ID'] || h['Message-Id'] || '',
    }
    return jsonResp(out)
  } catch (e) {
    return errResp((e as Error).message, 500)
  }
}

async function handleGmailDraft(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const body = (await req.json()) as {
    to: string
    subject: string
    body: string
    threadId?: string
    inReplyTo?: string
  }
  if (!body.to || !body.subject || !body.body) return errResp('to, subject, body required', 400)
  try {
    const headers = [
      `To: ${body.to}`,
      `Subject: ${body.subject}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'MIME-Version: 1.0',
    ]
    if (body.inReplyTo) {
      headers.push(`In-Reply-To: ${body.inReplyTo}`)
      headers.push(`References: ${body.inReplyTo}`)
    }
    const raw = b64urlEncode([...headers, '', body.body].join('\r\n'))
    const payload: { message: { raw: string; threadId?: string } } = { message: { raw } }
    if (body.threadId) payload.message.threadId = body.threadId
    const r = await googleFetch(t, env, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    if (!r.ok) return errResp((await r.text()).slice(0, 300), r.status)
    const data = (await r.json()) as GmailDraftResponse
    return jsonResp({
      id: data.id,
      messageId: data.message?.id,
      threadId: data.message?.threadId,
    })
  } catch (e) {
    return errResp((e as Error).message, 500)
  }
}

async function handleGmailLabelsList(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const r = await googleFetch(t, env, 'https://gmail.googleapis.com/gmail/v1/users/me/labels')
  if (!r.ok) return errResp((await r.text()).slice(0, 300), r.status)
  const data = (await r.json()) as GmailLabelsResponse
  return jsonResp({
    labels: (data.labels || []).map((l) => ({ id: l.id, name: l.name, type: l.type })),
  })
}

async function handleGmailLabelsCreate(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const body = (await req.json()) as { name: string }
  if (!body.name) return errResp('name required', 400)
  const r = await googleFetch(t, env, 'https://gmail.googleapis.com/gmail/v1/users/me/labels', {
    method: 'POST',
    body: JSON.stringify({
      name: body.name,
      labelListVisibility: 'labelShow',
      messageListVisibility: 'show',
    }),
  })
  if (!r.ok) return errResp((await r.text()).slice(0, 300), r.status)
  const data = (await r.json()) as GmailLabel
  return jsonResp({ id: data.id, name: data.name })
}

async function handleGmailLabelsModify(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const body = (await req.json()) as {
    messageId: string
    addLabelNames?: string[]
    removeLabelNames?: string[]
    createMissing?: boolean
  }
  if (!body.messageId) return errResp('messageId required', 400)

  const lr = await googleFetch(t, env, 'https://gmail.googleapis.com/gmail/v1/users/me/labels')
  if (!lr.ok) return errResp((await lr.text()).slice(0, 300), lr.status)
  const ld = (await lr.json()) as GmailLabelsResponse
  const map: Record<string, string> = {}
  for (const l of ld.labels || []) {
    if (l.name && l.id) map[l.name] = l.id
  }

  const addIds: string[] = []
  for (const n of body.addLabelNames || []) {
    if (map[n]) {
      addIds.push(map[n])
    } else if (body.createMissing) {
      const cr = await googleFetch(t, env, 'https://gmail.googleapis.com/gmail/v1/users/me/labels', {
        method: 'POST',
        body: JSON.stringify({
          name: n,
          labelListVisibility: 'labelShow',
          messageListVisibility: 'show',
        }),
      })
      if (cr.ok) {
        const cd = (await cr.json()) as GmailLabel
        if (cd.id) {
          map[n] = cd.id
          addIds.push(cd.id)
        }
      }
    }
  }
  const removeIds: string[] = []
  for (const n of body.removeLabelNames || []) if (map[n]) removeIds.push(map[n])

  const mr = await googleFetch(
    t,
    env,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${body.messageId}/modify`,
    {
      method: 'POST',
      body: JSON.stringify({ addLabelIds: addIds, removeLabelIds: removeIds }),
    },
  )
  if (!mr.ok) return errResp((await mr.text()).slice(0, 300), mr.status)
  return jsonResp({ ok: true, addedIds: addIds, removedIds: removeIds })
}

async function handleCalendarList(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const body = (await req.json()) as { timeMin: string; timeMax: string; calendarId?: string }
  if (!body.timeMin || !body.timeMax) return errResp('timeMin, timeMax required', 400)
  const cal = encodeURIComponent(body.calendarId || 'primary')
  const u = new URL(`https://www.googleapis.com/calendar/v3/calendars/${cal}/events`)
  u.searchParams.set('timeMin', body.timeMin)
  u.searchParams.set('timeMax', body.timeMax)
  u.searchParams.set('singleEvents', 'true')
  u.searchParams.set('orderBy', 'startTime')
  const r = await googleFetch(t, env, u.toString())
  if (!r.ok) return errResp((await r.text()).slice(0, 300), r.status)
  const data = (await r.json()) as CalendarListResponse
  const events: CalendarEvent[] = (data.items || []).map((e) => ({
    id: e.id || '',
    summary: e.summary || '(no title)',
    start: (e.start as CalendarEvent['start']) || {},
    end: (e.end as CalendarEvent['end']) || {},
    htmlLink: e.htmlLink || '',
  }))
  return jsonResp({ events })
}

async function handleCalendarCreate(req: Request, env: Env): Promise<Response> {
  const t = requireToken(req, env)
  if (t instanceof Response) return t
  const body = (await req.json()) as {
    calendarId?: string
    summary: string
    description?: string
    start: { dateTime: string; timeZone?: string }
    end: { dateTime: string; timeZone?: string }
    attendees?: Array<{ email: string }>
    location?: string
  }
  if (!body.summary || !body.start?.dateTime || !body.end?.dateTime)
    return errResp('summary, start.dateTime, end.dateTime required', 400)
  const cal = encodeURIComponent(body.calendarId || 'primary')
  const r = await googleFetch(
    t,
    env,
    `https://www.googleapis.com/calendar/v3/calendars/${cal}/events`,
    {
      method: 'POST',
      body: JSON.stringify({
        summary: body.summary,
        description: body.description,
        start: body.start,
        end: body.end,
        attendees: body.attendees,
        location: body.location,
      }),
    },
  )
  if (!r.ok) return errResp((await r.text()).slice(0, 300), r.status)
  const data = (await r.json()) as CalendarEventRaw
  return jsonResp({ id: data.id, htmlLink: data.htmlLink, status: data.status })
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
    const url = new URL(req.url)
    const path = url.pathname || '/'
    const m = req.method

    if (m === 'POST' && (path === '/' || path === '/llm')) return handleLLM(req, env)

    if (m === 'GET' && path === '/oauth/google/start') return handleOAuthStart(req, env)
    if (m === 'GET' && path === '/oauth/google/callback') return handleOAuthCallback(req, env)
    if (m === 'GET' && path === '/oauth/google/status') return handleGoogleStatus(req, env)
    if (m === 'POST' && path === '/oauth/google/disconnect') return handleGoogleDisconnect(req, env)

    if (m === 'POST' && path === '/gmail/search') return handleGmailSearch(req, env)
    if (m === 'POST' && path === '/gmail/get') return handleGmailGet(req, env)
    if (m === 'POST' && path === '/gmail/draft') return handleGmailDraft(req, env)
    if (m === 'POST' && path === '/gmail/labels/list') return handleGmailLabelsList(req, env)
    if (m === 'POST' && path === '/gmail/labels/create') return handleGmailLabelsCreate(req, env)
    if (m === 'POST' && path === '/gmail/labels/modify') return handleGmailLabelsModify(req, env)

    if (m === 'POST' && path === '/calendar/events/list') return handleCalendarList(req, env)
    if (m === 'POST' && path === '/calendar/events/create') return handleCalendarCreate(req, env)

    return new Response('Not found', { status: 404, headers: CORS })
  },
}
