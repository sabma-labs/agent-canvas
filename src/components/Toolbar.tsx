import { useEffect, useState } from 'react'
import {
  Play,
  Settings,
  Share2,
  Download,
  Upload,
  LayoutTemplate,
  ChevronDown,
  Timer,
  Square,
  Moon,
  Sun,
} from 'lucide-react'
import { useStore } from '../store'
import { runWorkflow, stopHeartbeatLoop } from '../engine'
import { TEMPLATES, Template } from '../templates'
import {
  getGoogleStatus,
  startGoogleOAuth,
  disconnectGoogle,
  GoogleStatus,
} from '../googleApi'
import { isTauri } from '../util'
import {
  whatsappStatus,
  whatsappQr,
  whatsappLogin,
  whatsappLogout,
  WhatsAppStatus,
} from '../messagingApi'
import { QRCodeSVG } from 'qrcode.react'
import { FlowEdge, FlowNode } from '../types'
import { ApiProvider, ProviderSettings } from '../store'
import { testProviderConnection } from '../llm'
import { getErrorMessage } from '../util'

interface WorkflowFile {
  app: 'agentcanvas'
  version: 1
  savedAt: string
  nodes: FlowNode[]
  edges: FlowEdge[]
}

type SettingsTab = 'general' | 'providers' | 'integrations'
const USER_TEMPLATES_KEY = 'agentcanvas_user_templates_v1'

const PROVIDER_META: Array<{ id: ApiProvider; label: string; hint: string }> = [
  { id: 'gemini', label: 'Gemini', hint: 'Google Gemini models and OCR' },
  { id: 'openai', label: 'OpenAI', hint: 'GPT models from OpenAI' },
  { id: 'anthropic', label: 'Anthropic', hint: 'Claude models' },
  { id: 'deepseek', label: 'DeepSeek', hint: 'DeepSeek chat and reasoning models' },
]

function toWorkflowPayload(raw: unknown): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const obj = raw as Record<string, unknown>
  const nodes = obj?.nodes
  const edges = obj?.edges
  if (!Array.isArray(nodes) || !Array.isArray(edges)) {
    throw new Error('Invalid workflow file: expected { nodes: [], edges: [] }')
  }
  return {
    nodes: nodes as FlowNode[],
    edges: edges as FlowEdge[],
  }
}

function makeWorkflowFilename(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `agentcanvas-workflow-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate(),
  )}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`
}

function readUserTemplates(): Template[] {
  try {
    const raw = localStorage.getItem(USER_TEMPLATES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (t): t is Template =>
        !!t &&
        typeof t === 'object' &&
        typeof (t as Template).id === 'string' &&
        Array.isArray((t as Template).nodes) &&
        Array.isArray((t as Template).edges),
    )
  } catch {
    return []
  }
}

function cloneNodes(nodes: FlowNode[]): FlowNode[] {
  return JSON.parse(JSON.stringify(nodes)) as FlowNode[]
}

function cloneEdges(edges: FlowEdge[]): FlowEdge[] {
  return JSON.parse(JSON.stringify(edges)) as FlowEdge[]
}

export function Toolbar() {
  const {
    isRunning,
    settings,
    updateSettings,
    nodes,
    edges,
    loadWorkflow,
  } = useStore()
  const [showSettings, setShowSettings] = useState(false)
  const [showTemplates, setShowTemplates] = useState(false)
  const [showHeartbeatPanel, setShowHeartbeatPanel] = useState(false)
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTab>('general')
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [userTemplates, setUserTemplates] = useState<Template[]>(() => readUserTemplates())

  const allTemplates = [...userTemplates, ...TEMPLATES]

  const nodeIdSet = new Set(nodes.map((n) => n.id))
  const validHeartbeatNodeIds = settings.heartbeatNodeIds.filter((id) => nodeIdSet.has(id))
  const heartbeatNodeSet = new Set(validHeartbeatNodeIds)

  useEffect(() => {
    if (validHeartbeatNodeIds.length !== settings.heartbeatNodeIds.length) {
      updateSettings({ heartbeatNodeIds: validHeartbeatNodeIds })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, settings.heartbeatNodeIds])

  const toggleHeartbeatNode = (id: string, checked: boolean) => {
    if (checked) {
      if (heartbeatNodeSet.has(id)) return
      updateSettings({ heartbeatNodeIds: [...settings.heartbeatNodeIds, id] })
      return
    }
    updateSettings({
      heartbeatNodeIds: settings.heartbeatNodeIds.filter((x) => x !== id),
    })
  }

  const selectAllHeartbeatNodes = () => {
    updateSettings({ heartbeatNodeIds: nodes.map((n) => n.id) })
  }

  const clearHeartbeatNodes = () => {
    updateSettings({ heartbeatNodeIds: [] })
  }

  const stopHeartbeat = () => {
    stopHeartbeatLoop()
  }

  // Handle the post-OAuth redirect hash. Worker sends users back with
  // #google=success or #google=error&detail=...
  useEffect(() => {
    const hash = window.location.hash
    if (!hash.startsWith('#google=')) return
    const params = new URLSearchParams(hash.slice(1))
    const status = params.get('google')
    const detail = params.get('detail') || ''
    history.replaceState(null, '', window.location.pathname + window.location.search)
    if (status === 'success') {
      setShowSettings(true)
    } else if (status === 'error') {
      alert(`Google connection failed: ${detail || 'unknown error'}`)
    }
  }, [])

  useEffect(() => {
    const saved = localStorage.getItem('agentcanvas_theme')
    if (saved === 'light' || saved === 'dark') {
      setTheme(saved)
      document.documentElement.classList.remove('theme-light', 'theme-dark')
      document.documentElement.classList.add(saved === 'dark' ? 'theme-dark' : 'theme-light')
      return
    }

    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    const initial = prefersDark ? 'dark' : 'light'
    setTheme(initial)
    document.documentElement.classList.remove('theme-light', 'theme-dark')
    document.documentElement.classList.add(initial === 'dark' ? 'theme-dark' : 'theme-light')
  }, [])

  const toggleTheme = () => {
    const next: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    localStorage.setItem('agentcanvas_theme', next)
    document.documentElement.classList.remove('theme-light', 'theme-dark')
    document.documentElement.classList.add(next === 'dark' ? 'theme-dark' : 'theme-light')
  }

  const loadTemplate = (id: string) => {
    const t = allTemplates.find((x) => x.id === id)
    if (!t) return
    loadWorkflow(
      cloneNodes(t.nodes),
      cloneEdges(t.edges),
    )
    setShowTemplates(false)
  }

  const saveCurrentAsTemplate = () => {
    if (!nodes.length) {
      alert('Current canvas is empty. Build a workflow first.')
      return
    }

    const defaultName = `My Workflow ${new Date().toLocaleDateString()}`
    const name = (window.prompt('Template name:', defaultName) || '').trim()
    if (!name) return

    const description = (
      window.prompt('Template description (optional):', 'Saved from current canvas') || ''
    ).trim()

    const next: Template = {
      id: `user_${Date.now().toString(36)}`,
      name,
      description: description || 'Saved from current canvas',
      pattern: 'sequential',
      nodes: cloneNodes(nodes),
      edges: cloneEdges(edges),
    }

    const merged = [next, ...userTemplates]
    setUserTemplates(merged)
    localStorage.setItem(USER_TEMPLATES_KEY, JSON.stringify(merged))
    alert(`Template saved: ${name}`)
  }

  const handleShare = async () => {
    const data = btoa(encodeURIComponent(JSON.stringify({ nodes, edges })))
    const url = `${window.location.origin}${window.location.pathname}#w=${data}`
    try {
      await navigator.clipboard.writeText(url)
      alert('Shareable URL copied to clipboard!')
    } catch {
      prompt('Copy this URL:', url)
    }
  }

  const handleExport = () => {
    if (!nodes.length) {
      alert('Current canvas is empty. Add nodes first, or export anyway after loading a workflow.')
      return
    }

    const payload: WorkflowFile = {
      app: 'agentcanvas',
      version: 1,
      savedAt: new Date().toISOString(),
      nodes,
      edges,
    }

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = makeWorkflowFilename()
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleImport = () => {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = '.json'
    inp.onchange = async () => {
      const f = inp.files?.[0]
      if (!f) return

      try {
        const text = await f.text()
        const raw = JSON.parse(text) as unknown
        const data = toWorkflowPayload(raw)
        loadWorkflow(data.nodes, data.edges)
        alert(`Workflow loaded: ${f.name}`)
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Unknown parse error'
        alert(`Failed to import workflow: ${msg}`)
      }
    }
    inp.click()
  }

  return (
    <>
      <div className="h-12 bg-canvas-panel border-b border-canvas-border flex items-center px-3 gap-2">
        <button
          onClick={() => {
            void runWorkflow()
          }}
          disabled={isRunning}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-sm font-semibold transition active:scale-[0.98] ${
            isRunning
              ? 'bg-canvas-accent text-white border border-canvas-accent shadow-[0_0_0_3px_rgb(var(--canvas-accent)/0.24)] animate-pulse'
              : 'bg-canvas-accent text-white border border-canvas-accent shadow-[0_8px_20px_rgb(var(--canvas-accent)/0.35)] hover:brightness-110'
          } disabled:opacity-60 disabled:cursor-not-allowed`}
        >
          <Play size={14} />
          {isRunning ? 'Running…' : 'Run'}
        </button>

        <div className="relative">
          <button
            onClick={() => setShowTemplates((v) => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium border ${
              showTemplates
                ? 'bg-canvas-accent/10 text-canvas-accent border-canvas-accent/40'
                : 'text-zinc-600 border-canvas-border hover:text-zinc-900 hover:bg-zinc-50'
            }`}
          >
            <LayoutTemplate size={12} />
            Templates
            <ChevronDown
              size={12}
              className={showTemplates ? 'rotate-180 transition' : 'transition'}
            />
          </button>

          {showTemplates && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowTemplates(false)}
              />
              <div className="absolute left-0 top-full mt-1 w-80 bg-canvas-panel border border-canvas-border rounded-lg shadow-lg z-50 p-2 space-y-1 max-h-[70vh] overflow-y-auto">
                <button
                  onClick={saveCurrentAsTemplate}
                  className="w-full text-left px-3 py-2 rounded-md border border-emerald-300/50 bg-emerald-500/10 hover:bg-emerald-500/15 transition"
                >
                  <div className="text-xs font-semibold text-emerald-700">+ Save Current as Template</div>
                  <div className="text-[10px] text-emerald-700/90 mt-0.5 leading-tight">
                    Store current canvas in your local template list.
                  </div>
                </button>

                {allTemplates.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => loadTemplate(t.id)}
                    className="w-full text-left px-3 py-2 rounded-md border border-canvas-border hover:border-canvas-accent hover:bg-zinc-50 transition"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-medium text-zinc-800">{t.name}</div>
                      <div
                        className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0"
                        style={{ background: '#7c6fff22', color: '#5b4fe0' }}
                      >
                        {t.pattern}
                      </div>
                    </div>
                    <div className="text-[10px] text-zinc-500 mt-0.5 leading-tight line-clamp-2">
                      {t.description}
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="relative">
          <button
            onClick={() => setShowHeartbeatPanel((v) => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-semibold border transition active:scale-[0.98] ${
              settings.heartbeatEnabled || showHeartbeatPanel
                ? 'bg-canvas-accent text-white border-canvas-accent shadow-[0_0_0_3px_rgb(var(--canvas-accent)/0.2)]'
                : 'text-zinc-600 border-canvas-border hover:text-zinc-900 hover:bg-zinc-50'
            }`}
            title="Heartbeat scheduler"
          >
            <Timer size={12} />
            Heartbeat
            <ChevronDown
              size={12}
              className={showHeartbeatPanel ? 'rotate-180 transition' : 'transition'}
            />
          </button>

          {showHeartbeatPanel && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowHeartbeatPanel(false)}
              />
              <div className="absolute left-0 top-full mt-1 w-96 bg-canvas-panel border border-canvas-border rounded-lg shadow-lg z-50 p-3 space-y-3 max-h-[70vh] overflow-y-auto">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                  Heartbeat Scheduler
                </div>

                <label className="flex items-center gap-2 text-xs text-zinc-700">
                  <input
                    type="checkbox"
                    checked={settings.heartbeatEnabled}
                    onChange={(e) => {
                      const nextEnabled = e.target.checked
                      updateSettings({ heartbeatEnabled: nextEnabled })
                      if (!nextEnabled) stopHeartbeat()
                    }}
                  />
                  Enable heartbeat scheduler after Run
                </label>

                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                    Interval (milliseconds)
                  </div>
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    className="w-full bg-canvas-bg border border-canvas-border rounded px-2 py-1.5 text-xs text-zinc-800"
                    value={settings.heartbeatIntervalMs}
                    onChange={(e) =>
                      updateSettings({
                        heartbeatIntervalMs: Math.max(1000, Number(e.target.value) || 15000),
                      })
                    }
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-zinc-700">
                  <input
                    type="checkbox"
                    checked={settings.heartbeatRunImmediately}
                    onChange={(e) =>
                      updateSettings({ heartbeatRunImmediately: e.target.checked })
                    }
                  />
                  Run one tick immediately after manual Run
                </label>

                <div className="border border-canvas-border rounded p-2 bg-canvas-bg space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Heartbeat Node Group
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      selected {heartbeatNodeSet.size} / {nodes.length}
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={selectAllHeartbeatNodes}
                      disabled={nodes.length === 0}
                      className="text-[11px] px-2 py-1 rounded border border-canvas-border text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                    >
                      Select All
                    </button>
                    <button
                      onClick={clearHeartbeatNodes}
                      disabled={heartbeatNodeSet.size === 0}
                      className="text-[11px] px-2 py-1 rounded border border-canvas-border text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                    >
                      Clear
                    </button>
                    <button
                      onClick={stopHeartbeat}
                      className="text-[11px] px-2 py-1 rounded border border-red-400/60 text-red-600 hover:bg-red-500/10 flex items-center gap-1"
                    >
                      <Square size={10} />
                      Stop Now
                    </button>
                  </div>

                  {nodes.length === 0 ? (
                    <div className="text-[11px] text-zinc-500 italic">
                      No nodes on canvas yet.
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto space-y-1">
                      {nodes.map((n) => {
                        const checked = heartbeatNodeSet.has(n.id)
                        return (
                          <label
                            key={n.id}
                            className="flex items-center gap-2 text-[11px] border border-canvas-border rounded px-2 py-1"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => toggleHeartbeatNode(n.id, e.target.checked)}
                            />
                            <span className="truncate text-zinc-700">{n.data.label}</span>
                            <span className="ml-auto text-[10px] uppercase tracking-wider text-zinc-500">
                              {n.type}
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex-1" />

        <div
          className="hidden md:flex items-center rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-700"
          title="Internal software for the AI_Native Founder Bootcamp. Distribution prohibited."
        >
          Internal Use Only
        </div>

        <button
          onClick={handleImport}
          className="p-1.5 rounded hover:bg-zinc-100 text-zinc-600 hover:text-zinc-900"
          title="Import workflow JSON"
        >
          <Download size={14} />
        </button>
        <button
          onClick={handleExport}
          className="p-1.5 rounded hover:bg-zinc-100 text-zinc-600 hover:text-zinc-900"
          title="Export workflow JSON"
        >
          <Upload size={14} />
        </button>
        <button
          onClick={handleShare}
          className="p-1.5 rounded hover:bg-zinc-100 text-zinc-600 hover:text-zinc-900"
          title="Copy shareable URL"
        >
          <Share2 size={14} />
        </button>
        <button
          onClick={toggleTheme}
          className="p-1.5 rounded hover:bg-zinc-100 text-zinc-600 hover:text-zinc-900"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>
        <button
          onClick={() => setShowSettings(true)}
          className="p-1.5 rounded hover:bg-zinc-100 text-zinc-600 hover:text-zinc-900"
        >
          <Settings size={14} />
        </button>
      </div>

      {showSettings && (
        <div
          className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="bg-canvas-panel border border-canvas-border rounded-lg w-[480px] max-h-[85vh] overflow-y-auto p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold mb-3 text-zinc-800">Settings</div>
            <div className="flex gap-2 mb-4">
              {[
                { id: 'general', label: 'General' },
                { id: 'providers', label: 'Providers' },
                { id: 'integrations', label: 'Integrations' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveSettingsTab(tab.id as SettingsTab)}
                  className={`px-3 py-1.5 text-xs rounded border transition ${
                    activeSettingsTab === tab.id
                      ? 'bg-canvas-accent/15 border-canvas-accent text-canvas-accent'
                      : 'border-canvas-border text-zinc-600 hover:bg-zinc-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="space-y-4">
              {activeSettingsTab === 'general' && (
                <>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                      API Mode
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => updateSettings({ apiMode: 'direct' })}
                        className={`flex-1 px-3 py-2 text-xs rounded border ${
                          settings.apiMode === 'direct'
                            ? 'bg-canvas-accent/15 border-canvas-accent text-canvas-accent'
                            : 'border-canvas-border text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        Direct (provider keys)
                      </button>
                      <button
                        onClick={() => updateSettings({ apiMode: 'proxy' })}
                        className={`flex-1 px-3 py-2 text-xs rounded border ${
                          settings.apiMode === 'proxy'
                            ? 'bg-canvas-accent/15 border-canvas-accent text-canvas-accent'
                            : 'border-canvas-border text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        Proxy (workshop token)
                      </button>
                    </div>
                  </div>

                  {settings.apiMode === 'proxy' && (
                    <>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                          Proxy URL
                        </div>
                        <input
                          className="w-full bg-canvas-bg border border-canvas-border rounded px-2 py-1.5 text-xs text-zinc-800 placeholder:text-zinc-400"
                          placeholder="https://your-worker.workers.dev"
                          value={settings.proxyUrl}
                          onChange={(e) => updateSettings({ proxyUrl: e.target.value })}
                        />
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                          Workshop Token
                        </div>
                        <input
                          className="w-full bg-canvas-bg border border-canvas-border rounded px-2 py-1.5 text-xs text-zinc-800 placeholder:text-zinc-400"
                          placeholder="workshop token provided by instructor"
                          value={settings.proxyToken}
                          onChange={(e) => updateSettings({ proxyToken: e.target.value })}
                        />
                      </div>
                    </>
                  )}

                  <div className="border-t border-canvas-border pt-4 space-y-2">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Legal Notice
                    </div>
                    <div className="rounded-lg border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-[11px] leading-relaxed text-zinc-700">
                      <div className="font-semibold text-zinc-800">
                        Internal Use Only · AI-Native Founder Bootcamp
                      </div>
                      <div className="mt-1">
                        AgentCanvas is proprietary software developed by the Surrey Academy for Blockchain and Metaverse Applications, University of Surrey.
                      </div>
                      <div>
                        Authors: Joe, Tao.
                      </div>
                      <div>
                        This software is for internal use only. Distribution, external sharing, or republication is strictly prohibited.
                      </div>
                    </div>
                  </div>

                </>
              )}

              {activeSettingsTab === 'providers' && (
                <ProviderSettingsPanel
                  apiMode={settings.apiMode}
                  providers={settings.providers}
                  deepseekThinkingMode={settings.deepseekThinkingMode}
                  onDeepseekThinkingModeChange={(deepseekThinkingMode) =>
                    updateSettings({ deepseekThinkingMode })
                  }
                  onChange={(providers) => updateSettings({ providers })}
                />
              )}

              {activeSettingsTab === 'integrations' && (
                <>
                  <div className="border-t border-canvas-border pt-4 first:border-t-0 first:pt-0">
                    <GoogleConnectionPanel />
                  </div>
                  <div className="border-t border-canvas-border pt-4">
                    <TelegramPanel />
                  </div>
                  <div className="border-t border-canvas-border pt-4">
                    <WhatsAppPanel />
                  </div>
                </>
              )}
            </div>

            <button
              onClick={() => setShowSettings(false)}
              className="mt-5 w-full py-2 bg-canvas-accent rounded text-white text-sm"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  )
}

function GoogleConnectionPanel() {
  const { settings, updateSettings } = useStore()
  const [status, setStatus] = useState<GoogleStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const tauri = isTauri()
  const webProxyReady =
    settings.apiMode === 'proxy' && !!settings.proxyUrl && !!settings.proxyToken

  // On desktop we can always check status (token lives in keychain).
  // On web we need proxy mode + token to even ask the worker.
  const canCheck = tauri || webProxyReady

  const refresh = async () => {
    if (!canCheck) {
      setStatus(null)
      return
    }
    setLoading(true)
    setErr(null)
    try {
      setStatus(await getGoogleStatus())
    } catch (e) {
      setErr((e as Error).message)
      setStatus({ connected: false })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.apiMode, settings.proxyUrl, settings.proxyToken])

  const connect = async () => {
    setConnecting(true)
    setErr(null)
    try {
      await startGoogleOAuth()
      // On web this is a redirect (we never reach here).
      // On desktop the call resolves once OAuth completes.
      await refresh()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setConnecting(false)
    }
  }

  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-2">
        Google Connection {tauri && <span className="text-zinc-400">· desktop</span>}
      </div>

      {tauri && (
        <div className="mb-3 space-y-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
              Google OAuth Client ID
            </div>
            <input
              className="w-full bg-canvas-bg border border-canvas-border rounded px-2 py-1.5 text-xs font-mono text-zinc-800 placeholder:text-zinc-400"
              placeholder="xxxxxxxx.apps.googleusercontent.com"
              value={settings.googleDesktopClientId}
              onChange={(e) =>
                updateSettings({ googleDesktopClientId: e.target.value })
              }
            />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
              Google OAuth Client Secret
            </div>
            <input
              type="password"
              className="w-full bg-canvas-bg border border-canvas-border rounded px-2 py-1.5 text-xs font-mono text-zinc-800 placeholder:text-zinc-400"
              placeholder="GOCSPX-..."
              value={settings.googleDesktopClientSecret}
              onChange={(e) =>
                updateSettings({ googleDesktopClientSecret: e.target.value })
              }
            />
          </div>
          <div className="text-[10px] text-zinc-500 leading-snug">
            Google Cloud Console → Credentials → Desktop app OAuth client.
          </div>
        </div>
      )}

      {!tauri && !webProxyReady && (
        <div className="text-[11px] text-zinc-500 italic">
          Web mode: switch API Mode to Proxy and set Proxy URL + Workshop Token to enable
          Gmail/Calendar tools.
        </div>
      )}

      {canCheck && loading && (
        <div className="text-[11px] text-zinc-500">checking…</div>
      )}

      {canCheck && !loading && status?.connected && (
        <div className="space-y-2">
          <div className="text-xs text-zinc-700">
            Connected as{' '}
            <span className="font-mono text-zinc-900">{status.email || '(unknown)'}</span>
          </div>
          <button
            onClick={async () => {
              try {
                await disconnectGoogle()
                refresh()
              } catch (e) {
                alert((e as Error).message)
              }
            }}
            className="text-[11px] px-2 py-1 rounded border border-canvas-border text-zinc-600 hover:bg-zinc-50"
          >
            Disconnect
          </button>
        </div>
      )}

      {canCheck && !loading && !status?.connected && (
        <div className="space-y-1">
          <button
            onClick={connect}
            disabled={connecting}
            className="text-xs px-3 py-1.5 rounded border border-canvas-accent text-canvas-accent hover:bg-canvas-accent/10 disabled:opacity-50"
          >
            {connecting ? 'Waiting for browser…' : 'Connect Google (Gmail + Calendar)'}
          </button>
          <div className="text-[10px] text-zinc-500">
            Required for any <span className="font-mono">gmail_*</span> or{' '}
            <span className="font-mono">calendar_*</span> tool node.
          </div>
          {err && <div className="text-[10px] text-red-600 mt-1">{err}</div>}
        </div>
      )}
    </div>
  )
}

function ProviderSettingsPanel({
  apiMode,
  providers,
  deepseekThinkingMode,
  onDeepseekThinkingModeChange,
  onChange,
}: {
  apiMode: 'proxy' | 'direct'
  providers: ProviderSettings
  deepseekThinkingMode: 'default' | 'thinking' | 'non-thinking'
  onDeepseekThinkingModeChange: (
    value: 'default' | 'thinking' | 'non-thinking',
  ) => void
  onChange: (providers: ProviderSettings) => void
}) {
  const [testState, setTestState] = useState<
    Partial<Record<ApiProvider, { status: 'idle' | 'testing' | 'success' | 'error'; message?: string }>>
  >({})

  const updateProvider = (provider: ApiProvider, patch: Partial<ProviderSettings[ApiProvider]>) => {
    onChange({
      ...providers,
      [provider]: {
        ...providers[provider],
        ...patch,
      },
    })
  }

  const runTest = async (provider: ApiProvider) => {
    const entry = providers[provider]
    if (!entry.enabled) {
      setTestState((state) => ({
        ...state,
        [provider]: { status: 'error', message: 'Provider is disabled' },
      }))
      return
    }
    if (!entry.apiKey.trim()) {
      setTestState((state) => ({
        ...state,
        [provider]: { status: 'error', message: 'API key is empty' },
      }))
      return
    }

    setTestState((state) => ({
      ...state,
      [provider]: { status: 'testing', message: 'Testing…' },
    }))

    try {
      const res = await testProviderConnection({
        provider,
        apiKey: entry.apiKey,
        deepseekThinkingMode,
      })
      setTestState((state) => ({
        ...state,
        [provider]: {
          status: 'success',
          message: `Connected with ${res.model}${res.text ? ` · ${res.text.slice(0, 32)}` : ''}`,
        },
      }))
    } catch (error) {
      setTestState((state) => ({
        ...state,
        [provider]: { status: 'error', message: getErrorMessage(error) },
      }))
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
          Model Providers
        </div>
        <div className="text-[11px] text-zinc-500 leading-snug">
          Each provider has an independent enable switch and API key. Canvas nodes use the key that matches the selected model provider.
          {apiMode === 'proxy' && ' Proxy mode bypasses these keys and uses your workshop proxy instead.'}
        </div>
      </div>

      {PROVIDER_META.map((provider) => {
        const value = providers[provider.id]
        const currentTest = testState[provider.id] || { status: 'idle' as const }
        return (
          <div
            key={provider.id}
            className="rounded-lg border border-canvas-border bg-canvas-bg p-3 space-y-2"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-zinc-800">{provider.label}</div>
                <div className="text-[10px] text-zinc-500">{provider.hint}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="flex items-center gap-2 text-[11px] text-zinc-700">
                  <input
                    type="checkbox"
                    checked={value.enabled}
                    onChange={(e) => updateProvider(provider.id, { enabled: e.target.checked })}
                  />
                  Enabled
                </label>
                <button
                  type="button"
                  disabled={currentTest.status === 'testing'}
                  onClick={() => void runTest(provider.id)}
                  className="px-2 py-1 text-[11px] rounded border border-canvas-border text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                >
                  {currentTest.status === 'testing' ? 'Testing…' : 'Test'}
                </button>
              </div>
            </div>

            <input
              type="password"
              className="w-full bg-canvas-panel border border-canvas-border rounded px-2 py-1.5 text-xs font-mono text-zinc-800 placeholder:text-zinc-400"
              placeholder={`${provider.label} API key`}
              value={value.apiKey}
              onChange={(e) => updateProvider(provider.id, { apiKey: e.target.value })}
            />

            {provider.id === 'deepseek' && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                  DeepSeek Thinking Mode (v4-flash)
                </div>
                <select
                  className="w-full bg-canvas-panel border border-canvas-border rounded px-2 py-1.5 text-xs text-zinc-800"
                  value={deepseekThinkingMode}
                  onChange={(e) =>
                    onDeepseekThinkingModeChange(
                      e.target.value as 'default' | 'thinking' | 'non-thinking',
                    )
                  }
                >
                  <option value="default">Default (provider decides)</option>
                  <option value="thinking">Thinking</option>
                  <option value="non-thinking">Non-thinking</option>
                </select>
                <div className="text-[10px] text-zinc-500 mt-1">
                  Applies to deepseek-v4-flash by mapping to legacy compatibility modes.
                </div>
              </div>
            )}

            {currentTest.status !== 'idle' && currentTest.message && (
              <div
                className={
                  currentTest.status === 'success'
                    ? 'text-[10px] text-emerald-600'
                    : currentTest.status === 'error'
                      ? 'text-[10px] text-red-600'
                      : 'text-[10px] text-zinc-500'
                }
              >
                {currentTest.message}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function TelegramPanel() {
  const { settings, updateSettings } = useStore()

  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-2">
        Telegram
      </div>
      <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
        Bot Token (from @BotFather)
      </div>
      <input
        type="password"
        className="w-full bg-canvas-bg border border-canvas-border rounded px-2 py-1.5 text-xs font-mono text-zinc-800 placeholder:text-zinc-400"
        placeholder="123456789:ABCdef..."
        value={settings.telegramBotToken}
        onChange={(e) => updateSettings({ telegramBotToken: e.target.value })}
      />
      <div className="text-[10px] text-zinc-500 mt-1 leading-snug">
        From{' '}
        <a
          href="https://t.me/BotFather"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          @BotFather
        </a>{' '}
        → <span className="font-mono">/newbot</span>.
      </div>
    </div>
  )
}

function WhatsAppPanel() {
  const { settings, updateSettings } = useStore()
  const [status, setStatus] = useState<WhatsAppStatus | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const tauri = isTauri()

  const refresh = async () => {
    if (!tauri) return
    try {
      const s = await whatsappStatus()
      setStatus(s)
      if (s.qrPending) {
        const q = await whatsappQr()
        setQr(q.qr)
      } else {
        setQr(null)
      }
      setErr(null)
    } catch (e) {
      setErr((e as Error).message)
      setStatus(null)
      setQr(null)
    }
  }

  useEffect(() => {
    if (!tauri) return
    refresh()
    // Light polling so QR appears + status updates without manual refresh
    const id = window.setInterval(refresh, 3000)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.whatsappSidecarPort])

  if (!tauri) {
    return (
      <div>
        <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-2">
          WhatsApp
        </div>
        <div className="text-[11px] text-zinc-500 italic">
          WhatsApp tools only work in the desktop app (Tauri) — they need the
          local Baileys sidecar.
        </div>
      </div>
    )
  }

  const connect = async () => {
    setBusy(true)
    setErr(null)
    try {
      await whatsappLogin()
      await refresh()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setBusy(true)
    try {
      await whatsappLogout()
      await refresh()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-2">
        WhatsApp <span className="text-zinc-400">· via local Baileys sidecar</span>
      </div>
      <div className="space-y-2">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
            Sidecar Port
          </div>
          <input
            type="number"
            className="w-full bg-canvas-bg border border-canvas-border rounded px-2 py-1.5 text-xs font-mono text-zinc-800"
            value={settings.whatsappSidecarPort}
            onChange={(e) =>
              updateSettings({
                whatsappSidecarPort: Number(e.target.value) || 51234,
              })
            }
          />
          <div className="text-[10px] text-zinc-500 mt-1 leading-snug">
            Sidecar runs locally; see README.
          </div>
        </div>

        {!status && (
          <div className="text-[11px] text-red-600">
            {err || 'Sidecar unreachable. Start it in a separate terminal.'}
          </div>
        )}

        {status?.connected && (
          <div className="space-y-2">
            <div className="text-xs text-zinc-700">
              Connected as{' '}
              <span className="font-mono text-zinc-900">
                {status.user?.id || '(unknown)'}
              </span>
            </div>
            <button
              onClick={disconnect}
              disabled={busy}
              className="text-[11px] px-2 py-1 rounded border border-canvas-border text-zinc-600 hover:bg-zinc-50 disabled:opacity-50"
            >
              {busy ? '…' : 'Disconnect'}
            </button>
          </div>
        )}

        {status && !status.connected && qr && (
          <div className="space-y-2">
            <div className="text-xs text-zinc-700">Scan with WhatsApp:</div>
            <div className="bg-white p-3 rounded border border-canvas-border inline-block">
              <QRCodeSVG value={qr} size={180} level="M" />
            </div>
            <div className="text-[10px] text-zinc-500 leading-snug">
              WhatsApp → Settings → Linked Devices.
            </div>
          </div>
        )}

        {status && !status.connected && !qr && (
          <div className="space-y-1">
            <button
              onClick={connect}
              disabled={busy}
              className="text-xs px-3 py-1.5 rounded border border-canvas-accent text-canvas-accent hover:bg-canvas-accent/10 disabled:opacity-50"
            >
              {busy ? 'Starting…' : 'Connect WhatsApp'}
            </button>
            <div className="text-[10px] text-zinc-500">
              A QR code will appear here.
            </div>
          </div>
        )}

        {err && status && (
          <div className="text-[10px] text-red-600 mt-1">{err}</div>
        )}
      </div>
    </div>
  )
}
