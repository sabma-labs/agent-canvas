import {
  Play,
  Bot,
  Wrench,
  GitFork,
  Split,
  Shield,
  FileText,
  Sparkles,
  Globe,
  Mail,
  Calendar,
  Send,
  MessageCircle,
} from 'lucide-react'
import { useStore } from '../store'
import { FlowNodeData, NodeKind, ToolType } from '../types'

interface PaletteItem {
  kind: NodeKind
  /** Default toolType when this palette item is added (for kind === 'tool'). */
  toolType?: ToolType
  /** Default node label after creation. */
  defaultLabel?: string
  label: string
  icon: React.ReactNode
  color: string
}

const STRUCTURE: PaletteItem[] = [
  { kind: 'input', label: 'Input', icon: <Play size={14} />, color: '#10b981' },
  { kind: 'agent', label: 'Agent', icon: <Bot size={14} />, color: '#7c6fff' },
  { kind: 'parallel', label: 'Parallel', icon: <GitFork size={14} />, color: '#ec4899' },
  { kind: 'router', label: 'Router', icon: <Split size={14} />, color: '#f59e0b' },
  { kind: 'gate', label: 'Gate', icon: <Shield size={14} />, color: '#f97316' },
  { kind: 'output', label: 'Output', icon: <FileText size={14} />, color: '#64748b' },
]

// Three tool families. Specific sub-type is configurable in the Inspector.
const TOOLS: PaletteItem[] = [
  {
    kind: 'tool',
    toolType: 'web_search',
    defaultLabel: 'Web',
    label: 'Web · Search / Fetch',
    icon: <Globe size={14} />,
    color: '#06b6d4',
  },
  {
    kind: 'tool',
    toolType: 'gmail_search',
    defaultLabel: 'Gmail',
    label: 'Gmail · Search / Get / Draft',
    icon: <Mail size={14} />,
    color: '#0891b2',
  },
  {
    kind: 'tool',
    toolType: 'calendar_events_create',
    defaultLabel: 'Calendar',
    label: 'Calendar · List / Create',
    icon: <Calendar size={14} />,
    color: '#0e7490',
  },
  {
    kind: 'tool',
    toolType: 'telegram_send_message',
    defaultLabel: 'Telegram',
    label: 'Telegram · Send / Updates',
    icon: <Send size={14} />,
    color: '#0088cc',
  },
  {
    kind: 'tool',
    toolType: 'whatsapp_send_message',
    defaultLabel: 'WhatsApp',
    label: 'WhatsApp · Send / Inbox',
    icon: <MessageCircle size={14} />,
    color: '#25d366',
  },
]

const ALL: PaletteItem[] = [...STRUCTURE, ...TOOLS]

function paletteToOverrides(p: PaletteItem): Partial<FlowNodeData> | undefined {
  if (p.kind !== 'tool' || !p.toolType) return undefined
  return {
    toolType: p.toolType,
    label: p.defaultLabel || p.label,
    params: {},
  } as Partial<FlowNodeData>
}

function encodePayload(p: PaletteItem): string {
  // Use text/plain-friendly format. WebKit sometimes drops custom MIME bodies.
  return p.toolType ? `${p.kind}|${p.toolType}` : p.kind
}

export function Sidebar() {
  const { addNode } = useStore()

  const dragHandler = (item: PaletteItem) => (e: React.DragEvent) => {
    const payload = encodePayload(item)
    e.dataTransfer.setData('text/plain', payload)
    // Keep the legacy custom type too so existing handlers don't break.
    e.dataTransfer.setData('application/reactflow', payload)
    e.dataTransfer.effectAllowed = 'move'
    console.log('[sidebar] dragstart payload=%o', payload)
  }

  const quickAdd = (item: PaletteItem) => {
    addNode(
      item.kind,
      { x: 200 + Math.random() * 300, y: 200 + Math.random() * 200 },
      paletteToOverrides(item),
    )
  }

  const renderRow = (p: PaletteItem) => (
    <div
      key={`${p.kind}-${p.toolType ?? ''}`}
      draggable
      onDragStart={dragHandler(p)}
      onDoubleClick={() => quickAdd(p)}
      className="flex items-center gap-2 px-2 py-1.5 rounded-md border border-canvas-border hover:border-canvas-accent hover:bg-zinc-50 cursor-grab active:cursor-grabbing transition"
      style={{ borderLeftColor: p.color, borderLeftWidth: 3 }}
      title="Drag to canvas or double-click to add"
    >
      <div style={{ color: p.color }}>{p.icon}</div>
      <div className="text-xs">{p.label}</div>
    </div>
  )

  return (
    <div className="w-60 bg-canvas-panel border-r border-canvas-border flex flex-col text-zinc-700">
      <div className="p-3 border-b border-canvas-border">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded bg-canvas-accent flex items-center justify-center">
            <Sparkles size={14} className="text-white" />
          </div>
          <div className="font-bold text-sm text-zinc-800">AgentCanvas</div>
        </div>
        <div className="text-[10px] text-zinc-500 mt-1">Multi-agent workflow builder</div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-2 font-semibold">
            Structure · drag or double-click
          </div>
          <div className="space-y-1">{STRUCTURE.map(renderRow)}</div>
        </div>

        <div>
          <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-2 font-semibold flex items-center gap-1">
            <Wrench size={10} /> Tools
          </div>
          <div className="space-y-1">{TOOLS.map(renderRow)}</div>
        </div>
      </div>
    </div>
  )
}

// Exposed for the Canvas drop handler; keeps the encoding in one place.
export { encodePayload, ALL as PALETTE_ITEMS }
