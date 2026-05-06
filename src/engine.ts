import { useStore } from './store'
import { callLLM, webSearch, urlFetch } from './llm'
import {
  gmailSearch,
  gmailGet,
  gmailDraft,
  gmailLabelsCreate,
  gmailLabelsModify,
  calendarEventsList,
  calendarEventsCreate,
} from './googleApi'
import {
  telegramSendMessage,
  telegramGetUpdates,
  telegramSendPhoto,
  whatsappSendMessage,
  whatsappGetInbox,
  whatsappStatus,
} from './messagingApi'
import { ocrExtractText } from './ocrApi'
import { csvAppendRows } from './bookkeepingApi'
import { FlowNode, FlowEdge, FlowNodeData, RunMetrics, ToolNodeData } from './types'
import { getErrorMessage } from './util'

type TelegramChatId = string | number

function toTelegramChatId(value: unknown): TelegramChatId | null {
  return typeof value === 'string' || typeof value === 'number' ? value : null
}

function parseJsonInput(input: string, errMsg: string, optional = false): any {
  let s = (input || '').trim()
  // Strip markdown code fences (agents often wrap JSON in ```json ... ```)
  s = s.replace(/^```\s*(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim()
  if (!s) {
    if (optional) return null
    throw new Error(`${errMsg} (got empty input)`)
  }
  try {
    return JSON.parse(s)
  } catch {
    // Last resort: pull out the first {...} or [...] block
    const m = s.match(/[\{\[][\s\S]*[\}\]]/)
    if (m) {
      try {
        return JSON.parse(m[0])
      } catch {}
    }
    if (optional) return null
    throw new Error(`${errMsg} — input was not valid JSON: ${s.slice(0, 120)}`)
  }
}

function buildOcrPayload(
  input: string,
  params: Record<string, unknown>,
): {
  payload: Record<string, unknown>
  provider?: 'openai' | 'anthropic' | 'gemini'
  model?: string
  maxChars?: number
} {
  const parsed = parseJsonInput(input, '', true)
  const payload: Record<string, unknown> =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? { ...(parsed as Record<string, unknown>) }
      : {}

  const raw = input.trim()
  if (!payload.imageUrl && !payload.imageBase64 && !payload.localPath && raw) {
    if (/^https?:\/\//i.test(raw)) {
      payload.imageUrl = raw
    } else if (/^data:image\//i.test(raw)) {
      payload.imageBase64 = raw
    } else if (/^[A-Za-z]:\\/.test(raw) || raw.startsWith('\\\\') || raw.startsWith('/')) {
      payload.localPath = raw
    }
  }

  if (typeof params.mimeType === 'string' && params.mimeType.trim()) {
    payload.mimeType = params.mimeType.trim()
  }
  if (typeof params.prompt === 'string' && params.prompt.trim()) {
    payload.prompt = params.prompt.trim()
  }

  if (!payload.imageUrl && !payload.imageBase64 && !payload.localPath) {
    throw new Error(
      'ocr_extract_text requires an image input: URL, local path, data URL, or JSON {imageUrl|imageBase64|localPath}.',
    )
  }

  const provider =
    params.provider === 'openai' ||
    params.provider === 'anthropic' ||
    params.provider === 'gemini'
      ? (params.provider as 'openai' | 'anthropic' | 'gemini')
      : undefined
  const model = typeof params.model === 'string' && params.model.trim() ? params.model.trim() : undefined
  const maxChars =
    typeof params.maxChars === 'number' && params.maxChars > 0
      ? Math.floor(params.maxChars)
      : undefined

  return { payload, provider, model, maxChars }
}

function interpolate(template: string, ctx: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => ctx[key] ?? `{{${key}}}`)
}

async function buildWhatsAppPayload(
  input: string,
  params: Record<string, unknown>,
): Promise<{ jid: string; text: string }> {
  const parsed = parseJsonInput(input, '', true)
  const obj =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null

  const jidFromParams = typeof params.jid === 'string' ? params.jid.trim() : ''
  const jidFromInput = typeof obj?.jid === 'string' ? obj.jid.trim() : ''
  const jidFromInbox =
    Array.isArray(obj?.messages) &&
    typeof (obj.messages[0] as { jid?: unknown } | undefined)?.jid === 'string'
      ? ((obj.messages[0] as { jid: string }).jid || '').trim()
      : ''

  let jid = jidFromParams || jidFromInput || jidFromInbox
  if (!jid) {
    try {
      const status = await whatsappStatus()
      jid = (status?.user?.id || '').trim()
    } catch {
      // Ignore and keep the explicit error below if no jid source can be resolved.
    }
  }
  if (!jid) {
    throw new Error(
      'whatsapp_send_message needs a jid. Set Tool Params jid, pass JSON {jid, text}, or connect WhatsApp so self jid can be auto-detected.',
    )
  }

  const textFromInput = typeof obj?.text === 'string' ? obj.text : input.trim()
  if (!textFromInput) {
    throw new Error('whatsapp_send_message got empty text')
  }

  const configuredMax =
    typeof params.maxChars === 'number' && params.maxChars > 0
      ? Math.floor(params.maxChars)
      : 280
  const maxChars = Math.min(configuredMax, 2000)
  const text =
    textFromInput.length > maxChars
      ? textFromInput.slice(0, maxChars)
      : textFromInput

  return { jid, text }
}

function findTelegramChatIdInUpdate(update: Record<string, any>): TelegramChatId | null {
  const candidates = [
    update?.message?.chat?.id,
    update?.edited_message?.chat?.id,
    update?.channel_post?.chat?.id,
    update?.edited_channel_post?.chat?.id,
    update?.callback_query?.message?.chat?.id,
    update?.my_chat_member?.chat?.id,
    update?.chat_member?.chat?.id,
  ]
  for (const c of candidates) {
    if (typeof c === 'string' || typeof c === 'number') return c
  }
  return null
}

function extractTelegramChatId(updatesRaw: unknown): TelegramChatId | null {
  if (!updatesRaw) return null
  if (Array.isArray(updatesRaw)) {
    for (let i = updatesRaw.length - 1; i >= 0; i -= 1) {
      const u = updatesRaw[i]
      if (u && typeof u === 'object') {
        const id = findTelegramChatIdInUpdate(u as Record<string, any>)
        if (id !== null) return id
      }
    }
    return null
  }
  if (typeof updatesRaw === 'object') {
    const obj = updatesRaw as Record<string, unknown>
    if (Array.isArray(obj.result)) return extractTelegramChatId(obj.result)
    return findTelegramChatIdInUpdate(obj as Record<string, any>)
  }
  return null
}

async function buildTelegramSendPayload(
  input: string,
  params: Record<string, unknown>,
): Promise<{
  chatId: TelegramChatId
  text: string
  parseMode?: 'Markdown' | 'HTML' | 'MarkdownV2'
  replyToMessageId?: number
}> {
  const parsed = parseJsonInput(input, '', true)
  const obj =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null

  const chatIdFromParams = toTelegramChatId(params.chatId)
  const chatIdFromInput = toTelegramChatId(obj?.chatId ?? obj?.chat_id)
  const chatIdFromUpdates = extractTelegramChatId(parsed)

  let chatId: TelegramChatId | null = chatIdFromParams || chatIdFromInput || chatIdFromUpdates
  const autoDetect =
    typeof params.autoDetectChatId === 'boolean'
      ? (params.autoDetectChatId as boolean)
      : true
  if (!chatId && autoDetect) {
    try {
      const updates = await telegramGetUpdates({ limit: 10, timeout: 0 })
      chatId = extractTelegramChatId(updates)
    } catch {
      // Keep user-facing error below if no chatId can be resolved.
    }
  }
  if (!chatId) {
    throw new Error(
      'telegram_send_message needs chatId. Set Tool Params chatId, pass JSON {chatId, text}, or interact with your bot first so chatId can be auto-detected from updates.',
    )
  }

  const textFromInput = typeof obj?.text === 'string' ? obj.text : input.trim()
  if (!textFromInput) {
    throw new Error('telegram_send_message got empty text')
  }

  const configuredMax =
    typeof params.maxChars === 'number' && params.maxChars > 0
      ? Math.floor(params.maxChars)
      : 4096
  const maxChars = Math.min(configuredMax, 4096)
  const text = textFromInput.length > maxChars ? textFromInput.slice(0, maxChars) : textFromInput

  const parseModeFromParams =
    params.parseMode === 'Markdown' ||
    params.parseMode === 'HTML' ||
    params.parseMode === 'MarkdownV2'
      ? (params.parseMode as 'Markdown' | 'HTML' | 'MarkdownV2')
      : undefined
  const parseModeFromInput =
    obj?.parseMode === 'Markdown' ||
    obj?.parseMode === 'HTML' ||
    obj?.parseMode === 'MarkdownV2'
      ? (obj.parseMode as 'Markdown' | 'HTML' | 'MarkdownV2')
      : undefined

  const replyFromParams =
    typeof params.replyToMessageId === 'number' ? params.replyToMessageId : undefined
  const replyFromInput =
    typeof obj?.replyToMessageId === 'number' ? obj.replyToMessageId : undefined

  return {
    chatId,
    text,
    parseMode: parseModeFromParams || parseModeFromInput,
    replyToMessageId: replyFromParams ?? replyFromInput,
  }
}

function getInputs(node: FlowNode, edges: FlowEdge[], nodes: FlowNode[]): string {
  const incoming = edges.filter((e) => e.target === node.id)
  if (incoming.length === 0) return ''
  const parts: string[] = []
  for (const e of incoming) {
    const src = nodes.find((n) => n.id === e.source)
    if (src?.data.output) {
      // Router uses edge labels to pick paths — only accept matching branch
      if (src.data.kind === 'router') {
        const selected = (src.data as { selectedRoute?: string }).selectedRoute
        if (e.sourceHandle && e.sourceHandle !== selected) continue
      }
      parts.push(src.data.output)
    }
  }
  return parts.join('\n\n---\n\n')
}

function topoLayers(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[][] {
  const inDeg = new Map<string, number>()
  nodes.forEach((n) => inDeg.set(n.id, 0))
  edges.forEach((e) => inDeg.set(e.target, (inDeg.get(e.target) || 0) + 1))

  const layers: FlowNode[][] = []
  let frontier = nodes.filter((n) => (inDeg.get(n.id) || 0) === 0)

  while (frontier.length > 0) {
    layers.push(frontier)
    const next: FlowNode[] = []
    for (const n of frontier) {
      for (const e of edges.filter((e) => e.source === n.id)) {
        const remaining = (inDeg.get(e.target) || 0) - 1
        inDeg.set(e.target, remaining)
        if (remaining === 0) {
          const tgt = nodes.find((x) => x.id === e.target)
          if (tgt) next.push(tgt)
        }
      }
    }
    frontier = next
  }
  return layers
}

interface RunWorkflowOptions {
  subsetNodeIds?: string[]
  fromHeartbeat?: boolean
}

let heartbeatTimer: ReturnType<typeof setInterval> | null = null
let heartbeatTickRunning = false

function clearHeartbeatTimer() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

export function stopHeartbeatLoop() {
  clearHeartbeatTimer()
}

function resetRuntimeForSubset(subset: Set<string>) {
  useStore.setState((state) => ({
    nodes: state.nodes.map((n) =>
      subset.has(n.id)
        ? {
            ...n,
            data: {
              ...n.data,
              state: 'idle',
              output: undefined,
              error: undefined,
              duration: undefined,
              tokens: undefined,
              cost: undefined,
            } as FlowNodeData,
          }
        : n,
    ),
  }))
}

async function runHeartbeatTick() {
  if (heartbeatTickRunning) return
  const { settings } = useStore.getState()
  if (!settings.heartbeatEnabled || settings.heartbeatNodeIds.length === 0) return
  heartbeatTickRunning = true
  try {
    await runWorkflow({
      subsetNodeIds: settings.heartbeatNodeIds,
      fromHeartbeat: true,
    })
  } finally {
    heartbeatTickRunning = false
  }
}

function startHeartbeatLoopFromSettings() {
  clearHeartbeatTimer()
  const { settings } = useStore.getState()
  if (!settings.heartbeatEnabled || settings.heartbeatNodeIds.length === 0) return
  const intervalMs = Math.max(1000, Math.floor(settings.heartbeatIntervalMs || 15000))
  heartbeatTimer = setInterval(() => {
    void runHeartbeatTick()
  }, intervalMs)
}

async function executeNode(node: FlowNode): Promise<void> {
  const { nodes, edges, settings, updateNode, setPendingGate, appendLog } = useStore.getState()
  const t0 = performance.now()
  updateNode(node.id, { state: 'running' })
  appendLog({
    level: 'info',
    nodeId: node.id,
    message: `[${node.data.kind}] ${node.data.label} started`,
  })

  if (settings.chaosMode && Math.random() < 0.3 && node.data.kind !== 'input') {
    await new Promise((r) => setTimeout(r, 400))
    updateNode(node.id, {
      state: 'error',
      error: 'Simulated failure (Chaos Mode). Add a Gate node to handle this.',
      duration: performance.now() - t0,
    })
    appendLog({
      level: 'warn',
      nodeId: node.id,
      message: `[${node.data.kind}] ${node.data.label} failed by Chaos Mode`,
    })
    throw new Error('chaos')
  }

  const input = getInputs(node, edges, nodes)

  try {
    if (node.data.kind === 'input') {
      updateNode(node.id, {
        state: 'complete',
        output: (node.data as FlowNodeData & { value: string }).value,
        duration: performance.now() - t0,
      })
      appendLog({
        level: 'info',
        nodeId: node.id,
        message: `[input] ${node.data.label} completed`,
      })
      return
    }

    if (node.data.kind === 'file_input') {
      const d = node.data as FlowNodeData & {
        fileName?: string
        mimeType?: string
        fileCategory?: 'image' | 'pdf' | 'unknown'
        fileDataUrl?: string
      }

      if (!d.fileDataUrl || !d.fileName) {
        throw new Error('file_input has no selected file. Upload a local PDF/image first.')
      }

      const payload: Record<string, unknown> = {
        fileName: d.fileName,
        mimeType: d.mimeType,
        fileCategory: d.fileCategory || 'unknown',
      }

      if (d.fileCategory === 'image') {
        payload.imageBase64 = d.fileDataUrl
      } else if (d.fileCategory === 'pdf') {
        payload.pdfBase64 = d.fileDataUrl
        payload.note = 'PDF uploaded. Current OCR tool expects image input (imageBase64/imageUrl/localPath).'
      }

      updateNode(node.id, {
        state: 'complete',
        output: JSON.stringify(payload, null, 2),
        duration: performance.now() - t0,
      })
      appendLog({
        level: 'info',
        nodeId: node.id,
        message: `[file_input] ${node.data.label} prepared ${String(payload.fileCategory || 'unknown')} payload`,
      })
      return
    }

    if (node.data.kind === 'agent') {
      const d = node.data as FlowNodeData & {
        model: string
        systemPrompt: string
        userPromptTemplate: string
      }
      const prompt = interpolate(d.userPromptTemplate, { input })
      const res = await callLLM(d.model, d.systemPrompt, prompt)
      updateNode(node.id, {
        state: 'complete',
        output: res.text,
        tokens: res.tokens,
        cost: res.cost,
        duration: performance.now() - t0,
      })
      appendLog({
        level: 'info',
        nodeId: node.id,
        message: `[agent] ${node.data.label} completed (${res.tokens} tokens)`,
      })
      return
    }

    if (node.data.kind === 'tool') {
      const d = node.data as ToolNodeData
      const params = d.params || {}
      let outRaw: unknown

      switch (d.toolType) {
        case 'web_search':
          outRaw = await webSearch(input)
          break
        case 'url_fetch':
          outRaw = await urlFetch(input)
          break
        case 'ocr_extract_text': {
          const cfg = buildOcrPayload(input, params)
          appendLog({
            level: 'info',
            nodeId: node.id,
            message: `[tool:ocr_extract_text] ${node.data.label} request provider=${cfg.provider || 'auto'} model=${cfg.model || 'auto'}`,
          })
          const ocr = (await ocrExtractText(cfg.payload, {
            provider: cfg.provider,
            model: cfg.model,
          })) as {
            text?: string
            [k: string]: unknown
          }
          if (cfg.maxChars && typeof ocr.text === 'string' && ocr.text.length > cfg.maxChars) {
            ocr.text = ocr.text.slice(0, cfg.maxChars)
          }
          outRaw = ocr
          break
        }
        case 'csv_append_rows': {
          const parsed = parseJsonInput(
            input,
            'csv_append_rows requires JSON from receipt/invoice classifier',
          )
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('csv_append_rows input must be a JSON object')
          }

          const payload = { ...(parsed as Record<string, unknown>) }
          const documentType =
            params.documentType === 'receipt' || params.documentType === 'invoice'
              ? (params.documentType as 'receipt' | 'invoice')
              : undefined
          const baseDir =
            typeof params.baseDir === 'string' && params.baseDir.trim()
              ? params.baseDir.trim()
              : undefined

          outRaw = await csvAppendRows(payload, { documentType, baseDir })
          break
        }

        case 'gmail_search': {
          const max =
            typeof params.maxResults === 'number' ? params.maxResults : 10
          outRaw = await gmailSearch(input.trim(), max)
          break
        }
        case 'gmail_get': {
          // Accept either a bare messageId string or a JSON {id} / {messageId}
          const trimmed = input.trim()
          let id = trimmed
          const parsed = parseJsonInput(trimmed, '', true)
          if (parsed && typeof parsed === 'object') {
            id = parsed.messageId || parsed.id || id
          }
          if (!id) throw new Error('gmail_get needs a messageId')
          outRaw = await gmailGet(id)
          break
        }
        case 'gmail_draft': {
          const p = parseJsonInput(
            input,
            'gmail_draft requires JSON {to, subject, body, threadId?, inReplyTo?}',
          )
          outRaw = await gmailDraft(p)
          break
        }
        case 'gmail_labels_create':
          outRaw = await gmailLabelsCreate(input.trim())
          break
        case 'gmail_labels_modify': {
          const fromInput = parseJsonInput(input, '', true)
          let messageId = ''
          let addNames: string[] | undefined
          let removeNames: string[] | undefined
          if (fromInput && typeof fromInput === 'object') {
            messageId =
              fromInput.messageId || fromInput.id || ''
            if (Array.isArray(fromInput.addLabelNames))
              addNames = fromInput.addLabelNames
            if (Array.isArray(fromInput.removeLabelNames))
              removeNames = fromInput.removeLabelNames
          } else if (typeof input === 'string' && input.trim()) {
            messageId = input.trim()
          }
          // Static params override input-derived
          if (Array.isArray(params.addLabelNames))
            addNames = params.addLabelNames as string[]
          if (Array.isArray(params.removeLabelNames))
            removeNames = params.removeLabelNames as string[]
          if (!messageId)
            throw new Error(
              'gmail_labels_modify needs messageId (string input, or JSON {messageId})',
            )
          outRaw = await gmailLabelsModify({
            messageId,
            addLabelNames: addNames,
            removeLabelNames: removeNames,
            createMissing:
              typeof params.createMissing === 'boolean'
                ? (params.createMissing as boolean)
                : true,
          })
          break
        }

        case 'calendar_events_list': {
          const p = parseJsonInput(
            input,
            'calendar_events_list requires JSON {timeMin, timeMax, calendarId?}',
          )
          outRaw = await calendarEventsList(p.timeMin, p.timeMax, p.calendarId)
          break
        }
        case 'calendar_events_create': {
          const p = parseJsonInput(
            input,
            'calendar_events_create requires JSON event payload',
          )
          outRaw = await calendarEventsCreate(p)
          break
        }

        case 'telegram_send_message': {
          const p = await buildTelegramSendPayload(input, params)
          outRaw = await telegramSendMessage(p)
          break
        }
        case 'telegram_get_updates': {
          // Input is optional; accept either empty or JSON {offset, limit, timeout}
          const p = parseJsonInput(input, '', true) || {}
          outRaw = await telegramGetUpdates(p)
          break
        }
        case 'telegram_send_photo': {
          const p = parseJsonInput(
            input,
            'telegram_send_photo requires JSON {chatId, photo, caption?}',
          )
          outRaw = await telegramSendPhoto(p)
          break
        }

        case 'whatsapp_send_message': {
          const p = await buildWhatsAppPayload(input, params)
          outRaw = await whatsappSendMessage(p)
          break
        }
        case 'whatsapp_get_inbox': {
          const p = parseJsonInput(input, '', true) || {}
          outRaw = await whatsappGetInbox(p)
          break
        }

        default:
          throw new Error(`Unknown toolType: ${(d as { toolType: string }).toolType}`)
      }

      const out =
        typeof outRaw === 'string' ? outRaw : JSON.stringify(outRaw, null, 2)
      updateNode(node.id, {
        state: 'complete',
        output: out,
        duration: performance.now() - t0,
      })
      appendLog({
        level: 'info',
        nodeId: node.id,
        message: `[tool:${d.toolType}] ${node.data.label} completed`,
      })
      return
    }

    if (node.data.kind === 'parallel') {
      updateNode(node.id, {
        state: 'complete',
        output: input,
        duration: performance.now() - t0,
      })
      appendLog({
        level: 'info',
        nodeId: node.id,
        message: `[parallel] ${node.data.label} completed`,
      })
      return
    }

    if (node.data.kind === 'router') {
      const d = node.data as FlowNodeData & {
        routes: string[]
        decisionPrompt: string
        model?: string
      }
      const prompt = interpolate(d.decisionPrompt, {
        input,
        routes: d.routes.join(', '),
      })
      const res = await callLLM(
        d.model || settings.defaultModel,
        'You are a routing decision engine. Reply with only the chosen route name.',
        prompt,
      )
      const picked =
        d.routes.find((r) => res.text.toLowerCase().includes(r.toLowerCase())) ||
        d.routes[0]
      updateNode(node.id, {
        state: 'complete',
        output: input,
        selectedRoute: picked,
        tokens: res.tokens,
        cost: res.cost,
        duration: performance.now() - t0,
      } as Partial<FlowNodeData>)
      appendLog({
        level: 'info',
        nodeId: node.id,
        message: `[router] ${node.data.label} selected route: ${picked}`,
      })
      return
    }

    if (node.data.kind === 'gate') {
      const d = node.data as FlowNodeData & { mode: string; message: string }
      updateNode(node.id, { state: 'waiting' })
      setPendingGate({ nodeId: node.id, message: d.message })

      // Wait for user decision
      const decision = await new Promise<'approved' | 'rejected'>((resolve) => {
        const unsub = useStore.subscribe((s) => {
          const self = s.nodes.find((n) => n.id === node.id)
          const r = (self?.data as { resolved?: 'approved' | 'rejected' })?.resolved
          if (r) {
            unsub()
            resolve(r)
          }
        })
      })

      setPendingGate(null)

      if (decision === 'rejected') {
        updateNode(node.id, {
          state: 'error',
          error: 'Rejected by human reviewer',
          duration: performance.now() - t0,
        })
        appendLog({
          level: 'warn',
          nodeId: node.id,
          message: `[gate] ${node.data.label} rejected by human reviewer`,
        })
        throw new Error('rejected')
      }

      updateNode(node.id, {
        state: 'complete',
        output: input,
        duration: performance.now() - t0,
      })
      appendLog({
        level: 'info',
        nodeId: node.id,
        message: `[gate] ${node.data.label} approved`,
      })
      return
    }

    if (node.data.kind === 'output') {
      updateNode(node.id, {
        state: 'complete',
        output: input,
        duration: performance.now() - t0,
      })
      appendLog({
        level: 'info',
        nodeId: node.id,
        message: `[output] ${node.data.label} completed`,
      })
      return
    }
  } catch (e) {
    const msg = getErrorMessage(e)
    if (msg !== 'chaos' && msg !== 'rejected') {
      updateNode(node.id, {
        state: 'error',
        error: msg,
        duration: performance.now() - t0,
      })
      appendLog({
        level: 'error',
        nodeId: node.id,
        message: `[${node.data.kind}] ${node.data.label} error: ${msg}`,
      })
    }
    throw e
  }
}

export async function runWorkflow(options: RunWorkflowOptions = {}): Promise<void> {
  const { nodes, edges, resetStates, setRunning, setMetrics, appendLog } = useStore.getState()
  const subset =
    options.subsetNodeIds && options.subsetNodeIds.length > 0
      ? new Set(options.subsetNodeIds)
      : null
  const fullRun = subset === null

  const runnableNodes = subset ? nodes.filter((n) => subset.has(n.id)) : nodes
  const runnableEdges = subset
    ? edges.filter((e) => subset.has(e.source) && subset.has(e.target))
    : edges

  if (runnableNodes.length === 0) return

  appendLog({
    level: 'info',
    message: `Workflow run started (${runnableNodes.length} nodes)` ,
  })

  if (fullRun) {
    if (!options.fromHeartbeat) {
      stopHeartbeatLoop()
    }
    resetStates()
    if (!options.fromHeartbeat) setRunning(true)
  } else {
    resetRuntimeForSubset(subset)
  }

  const t0 = performance.now()
  const layers = topoLayers(runnableNodes, runnableEdges)

  try {
    for (const layer of layers) {
      const results = await Promise.allSettled(layer.map((n) => executeNode(n)))
      const failures = results.filter((r) => r.status === 'rejected')
      if (failures.length === layer.length && layer.length > 0) {
        throw new Error('All nodes in layer failed')
      }
    }
  } catch (e) {
    console.error('Workflow aborted:', e)
    appendLog({
      level: 'error',
      message: `Workflow aborted: ${(e as Error).message}`,
    })
  }

  const finalNodes = useStore
    .getState()
    .nodes.filter((n) => (subset ? subset.has(n.id) : true))
  const metrics: RunMetrics = {
    totalMs: performance.now() - t0,
    totalTokens: finalNodes.reduce((s, n) => s + (n.data.tokens || 0), 0),
    totalCost: finalNodes.reduce((s, n) => s + (n.data.cost || 0), 0),
  }
  setMetrics(metrics)
  appendLog({
    level: 'info',
    message: `Workflow run finished in ${(metrics.totalMs / 1000).toFixed(2)}s`,
  })

  if (fullRun && !options.fromHeartbeat) {
    setRunning(false)

    const { settings } = useStore.getState()
    if (settings.heartbeatEnabled && settings.heartbeatNodeIds.length > 0) {
      if (settings.heartbeatRunImmediately) {
        void runHeartbeatTick()
      }
      startHeartbeatLoopFromSettings()
    } else {
      stopHeartbeatLoop()
    }
  }
}
