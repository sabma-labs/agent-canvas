import { create } from 'zustand'
import {
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  Connection,
  NodeChange,
  EdgeChange,
} from '@xyflow/react'
import { FlowNode, FlowEdge, NodeKind, FlowNodeData, RunMetrics } from './types'
import { getToolDefinition } from './tools'

export interface RuntimeLogEntry {
  id: string
  ts: number
  level: 'info' | 'warn' | 'error'
  message: string
  nodeId?: string
}

export type ApiProvider = 'openai' | 'anthropic' | 'gemini' | 'deepseek'

export interface ProviderSetting {
  enabled: boolean
  apiKey: string
}

export type ProviderSettings = Record<ApiProvider, ProviderSetting>

interface Settings {
  apiMode: 'proxy' | 'direct'
  proxyUrl: string
  proxyToken: string
  providers: ProviderSettings
  apiKey: string
  defaultModel: string
  chaosMode: boolean
  /** Google Cloud OAuth Client ID for Desktop client type (used in Tauri). */
  googleDesktopClientId: string
  /** Google Cloud OAuth Client Secret for Desktop client type. Google requires
   *  this even with PKCE for desktop clients. */
  googleDesktopClientSecret: string
  /** Telegram Bot API token from @BotFather. */
  telegramBotToken: string
  /** Localhost port the WhatsApp Baileys sidecar listens on. */
  whatsappSidecarPort: number
  /** DeepSeek v4-flash reasoning mode preference. */
  deepseekThinkingMode: 'default' | 'thinking' | 'non-thinking'
  /** Enable scheduled heartbeat execution for a selected node group. */
  heartbeatEnabled: boolean
  /** Interval between heartbeat executions in milliseconds. */
  heartbeatIntervalMs: number
  /** Node IDs included in the heartbeat group. */
  heartbeatNodeIds: string[]
  /** Run one heartbeat tick immediately after manual Run finishes. */
  heartbeatRunImmediately: boolean
}

interface Store {
  nodes: FlowNode[]
  edges: FlowEdge[]
  selectedId: string | null
  isRunning: boolean
  runMetrics: RunMetrics | null
  pendingGate: { nodeId: string; message: string } | null
  runtimeLogs: RuntimeLogEntry[]
  settings: Settings

  onNodesChange: (c: NodeChange[]) => void
  onEdgesChange: (c: EdgeChange[]) => void
  onConnect: (c: Connection) => void
  addNode: (
    kind: NodeKind,
    position: { x: number; y: number },
    overrides?: Partial<FlowNodeData>,
  ) => void
  updateNode: (id: string, data: Partial<FlowNodeData>) => void
  deleteNode: (id: string) => void
  setSelected: (id: string | null) => void
  loadWorkflow: (nodes: FlowNode[], edges: FlowEdge[]) => void
  resetStates: () => void
  setRunning: (running: boolean) => void
  setMetrics: (m: RunMetrics | null) => void
  setPendingGate: (g: { nodeId: string; message: string } | null) => void
  appendLog: (entry: Omit<RuntimeLogEntry, 'id' | 'ts'>) => void
  clearLogs: () => void
  updateSettings: (s: Partial<Settings>) => void
}

const makeDefaultData = (kind: NodeKind): FlowNodeData => {
  const base = { state: 'idle' as const }
  switch (kind) {
    case 'input':
      return { ...base, kind, label: 'Input', value: '' }
    case 'file_input':
      return {
        ...base,
        kind,
        label: 'File Input',
        fileName: '',
        mimeType: '',
        fileSize: 0,
        fileCategory: 'unknown',
        fileDataUrl: '',
      }
    case 'agent':
      return {
        ...base,
        kind,
        label: 'New Agent',
        role: 'Researcher',
        model: 'gpt-4o-mini',
        systemPrompt: 'You are a helpful assistant.',
        userPromptTemplate: '{{input}}',
      }
    case 'tool':
      return {
        ...base,
        kind,
        label: getToolDefinition('web_search')?.defaultNodeLabel || 'Web Search',
        toolType: 'web_search',
        params: {},
      }
    case 'parallel':
      return { ...base, kind, label: 'Parallel' }
    case 'router':
      return {
        ...base,
        kind,
        label: 'Router',
        routes: ['path_a', 'path_b'],
        decisionPrompt:
          'Based on the input, choose one of: {{routes}}. Reply with only the chosen name.',
        model: 'gpt-4o-mini',
      }
    case 'gate':
      return {
        ...base,
        kind,
        label: 'Governance Gate',
        mode: 'human_approval',
        threshold: 0.7,
        message: 'Review the upstream output before proceeding.',
      }
    case 'output':
      return { ...base, kind, label: 'Output' }
  }
}

function readProviderSetting(
  provider: ApiProvider,
  fallbackApiKey = '',
): ProviderSetting {
  const key = localStorage.getItem(`agentcanvas_provider_${provider}_api_key`) || ''
  const enabledRaw = localStorage.getItem(`agentcanvas_provider_${provider}_enabled`)
  const enabled = enabledRaw === null ? provider === 'gemini' : enabledRaw === 'true'

  return {
    enabled,
    apiKey: key || (provider === 'gemini' ? fallbackApiKey : ''),
  }
}

function readProviderSettings(fallbackApiKey = ''): ProviderSettings {
  return {
    openai: readProviderSetting('openai', fallbackApiKey),
    anthropic: readProviderSetting('anthropic', fallbackApiKey),
    gemini: readProviderSetting('gemini', fallbackApiKey),
    deepseek: readProviderSetting('deepseek', fallbackApiKey),
  }
}

let idCounter = 1
const newId = () => `n${idCounter++}_${Date.now().toString(36)}`

export const useStore = create<Store>((set, get) => ({
  // Keep the legacy global API key for backward compatibility and migration.
  nodes: [],
  edges: [],
  selectedId: null,
  isRunning: false,
  runMetrics: null,
  pendingGate: null,
  runtimeLogs: [],
  settings: {
    apiMode: 'direct',
    proxyUrl: '',
    proxyToken: '',
    apiKey: localStorage.getItem('agentcanvas_api_key') || '',
    providers: readProviderSettings(localStorage.getItem('agentcanvas_api_key') || ''),
    defaultModel: 'gpt-4o-mini',
    chaosMode: false,
    googleDesktopClientId: localStorage.getItem('agentcanvas_google_desktop_client_id') || '',
    googleDesktopClientSecret: localStorage.getItem('agentcanvas_google_desktop_client_secret') || '',
    telegramBotToken: localStorage.getItem('agentcanvas_telegram_bot_token') || '',
    whatsappSidecarPort:
      Number(localStorage.getItem('agentcanvas_whatsapp_sidecar_port')) || 51234,
    deepseekThinkingMode:
      (localStorage.getItem('agentcanvas_deepseek_thinking_mode') as
        | 'default'
        | 'thinking'
        | 'non-thinking') || 'default',
    heartbeatEnabled:
      localStorage.getItem('agentcanvas_heartbeat_enabled') === 'true',
    heartbeatIntervalMs:
      Number(localStorage.getItem('agentcanvas_heartbeat_interval_ms')) || 15000,
    heartbeatNodeIds: (() => {
      try {
        const raw = localStorage.getItem('agentcanvas_heartbeat_node_ids')
        const parsed = raw ? JSON.parse(raw) : []
        return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []
      } catch {
        return []
      }
    })(),
    heartbeatRunImmediately:
      localStorage.getItem('agentcanvas_heartbeat_run_immediately') !== 'false',
  },

  onNodesChange: (changes) =>
    set({ nodes: applyNodeChanges(changes, get().nodes) as FlowNode[] }),

  onEdgesChange: (changes) =>
    set({ edges: applyEdgeChanges(changes, get().edges) as FlowEdge[] }),

  onConnect: (connection) =>
    set({ edges: addEdge(connection, get().edges) as FlowEdge[] }),

  addNode: (kind, position, overrides) => {
    const node: FlowNode = {
      id: newId(),
      type: kind,
      position,
      data: { ...makeDefaultData(kind), ...(overrides || {}) } as FlowNodeData,
    }
    set({ nodes: [...get().nodes, node], selectedId: node.id })
  },

  updateNode: (id, data) =>
    set({
      nodes: get().nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, ...data } as FlowNodeData } : n,
      ),
    }),

  deleteNode: (id) =>
    set({
      nodes: get().nodes.filter((n) => n.id !== id),
      edges: get().edges.filter((e) => e.source !== id && e.target !== id),
      selectedId: get().selectedId === id ? null : get().selectedId,
    }),

  setSelected: (id) => set({ selectedId: id }),

  loadWorkflow: (nodes, edges) =>
    set({ nodes, edges, selectedId: null, runMetrics: null }),

  resetStates: () =>
    set({
      nodes: get().nodes.map((n) => ({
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
      })),
      runMetrics: null,
    }),

  setRunning: (running) => set({ isRunning: running }),
  setMetrics: (m) => set({ runMetrics: m }),
  setPendingGate: (g) => set({ pendingGate: g }),
  appendLog: (entry) =>
    set((state) => {
      const next: RuntimeLogEntry = {
        id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        ts: Date.now(),
        ...entry,
      }
      const logs = [...state.runtimeLogs, next]
      return { runtimeLogs: logs.slice(-300) }
    }),
  clearLogs: () => set({ runtimeLogs: [] }),

  updateSettings: (s) => {
    const next = { ...get().settings, ...s }
    set({ settings: next })
    if (s.apiKey !== undefined) {
      localStorage.setItem('agentcanvas_api_key', s.apiKey)
    }
    if (s.providers !== undefined) {
      const providers = s.providers
      ;(Object.keys(providers) as ApiProvider[]).forEach((provider) => {
        localStorage.setItem(
          `agentcanvas_provider_${provider}_enabled`,
          String(providers[provider].enabled),
        )
        localStorage.setItem(
          `agentcanvas_provider_${provider}_api_key`,
          providers[provider].apiKey,
        )
      })
    }
    if (s.googleDesktopClientId !== undefined) {
      localStorage.setItem('agentcanvas_google_desktop_client_id', s.googleDesktopClientId)
    }
    if (s.googleDesktopClientSecret !== undefined) {
      localStorage.setItem('agentcanvas_google_desktop_client_secret', s.googleDesktopClientSecret)
    }
    if (s.telegramBotToken !== undefined) {
      localStorage.setItem('agentcanvas_telegram_bot_token', s.telegramBotToken)
    }
    if (s.whatsappSidecarPort !== undefined) {
      localStorage.setItem(
        'agentcanvas_whatsapp_sidecar_port',
        String(s.whatsappSidecarPort),
      )
    }
    if (s.deepseekThinkingMode !== undefined) {
      localStorage.setItem(
        'agentcanvas_deepseek_thinking_mode',
        s.deepseekThinkingMode,
      )
    }
    if (s.heartbeatEnabled !== undefined) {
      localStorage.setItem(
        'agentcanvas_heartbeat_enabled',
        String(s.heartbeatEnabled),
      )
    }
    if (s.heartbeatIntervalMs !== undefined) {
      localStorage.setItem(
        'agentcanvas_heartbeat_interval_ms',
        String(Math.max(1000, Math.floor(s.heartbeatIntervalMs))),
      )
    }
    if (s.heartbeatNodeIds !== undefined) {
      localStorage.setItem(
        'agentcanvas_heartbeat_node_ids',
        JSON.stringify(s.heartbeatNodeIds),
      )
    }
    if (s.heartbeatRunImmediately !== undefined) {
      localStorage.setItem(
        'agentcanvas_heartbeat_run_immediately',
        String(s.heartbeatRunImmediately),
      )
    }
  },
}))
