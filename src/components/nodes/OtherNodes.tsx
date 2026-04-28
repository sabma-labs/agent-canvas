import { Node, NodeProps } from '@xyflow/react'
import { Wrench, GitFork, Split, Shield, FileText } from 'lucide-react'
import { NodeShell } from './NodeShell'
import {
  ToolNodeData,
  ToolType,
  ParallelNodeData,
  RouterNodeData,
  GateNodeData,
  OutputNodeData,
} from '../../types'

const TOOL_SUBTITLES: Record<ToolType, string> = {
  web_search: 'WEB SEARCH',
  url_fetch: 'URL FETCH',
  gmail_search: 'GMAIL · SEARCH',
  gmail_get: 'GMAIL · GET',
  gmail_draft: 'GMAIL · DRAFT',
  gmail_labels_create: 'GMAIL · LABEL+',
  gmail_labels_modify: 'GMAIL · LABEL ±',
  calendar_events_list: 'CALENDAR · LIST',
  calendar_events_create: 'CALENDAR · CREATE',
  telegram_send_message: 'TELEGRAM · SEND',
  telegram_get_updates: 'TELEGRAM · UPDATES',
  telegram_send_photo: 'TELEGRAM · PHOTO',
  whatsapp_send_message: 'WHATSAPP · SEND',
  whatsapp_get_inbox: 'WHATSAPP · INBOX',
}

export function ToolNode({ data: d, selected }: NodeProps<Node<ToolNodeData>>) {
  return (
    <NodeShell
      icon={<Wrench size={14} />}
      title={d.label}
      subtitle={TOOL_SUBTITLES[d.toolType] || String(d.toolType).toUpperCase()}
      state={d.state}
      selected={selected}
      accent="#06b6d4"
    />
  )
}

export function ParallelNode({ data: d, selected }: NodeProps<Node<ParallelNodeData>>) {
  return (
    <NodeShell
      icon={<GitFork size={14} />}
      title={d.label}
      subtitle="PARALLEL FAN-OUT"
      state={d.state}
      selected={selected}
      accent="#ec4899"
    >
      <div className="text-[10px] text-zinc-500 italic">
        Connect multiple downstream nodes — they run in parallel
      </div>
    </NodeShell>
  )
}

export function RouterNode({ data: d, selected }: NodeProps<Node<RouterNodeData>>) {
  return (
    <NodeShell
      icon={<Split size={14} />}
      title={d.label}
      subtitle="LLM ROUTER"
      state={d.state}
      selected={selected}
      outputHandles={d.routes}
      accent="#f59e0b"
    >
      <div className="space-y-1">
        {d.routes.map((r) => (
          <div
            key={r}
            className={`text-xs font-mono px-2 py-0.5 rounded ${
              d.selectedRoute === r
                ? 'bg-amber-500/20 text-amber-700'
                : 'text-zinc-500'
            }`}
          >
            {r}
          </div>
        ))}
      </div>
    </NodeShell>
  )
}

export function GateNode({ data: d, selected }: NodeProps<Node<GateNodeData>>) {
  return (
    <NodeShell
      icon={<Shield size={14} />}
      title={d.label}
      subtitle="GOVERNANCE GATE"
      state={d.state}
      selected={selected}
      accent="#f97316"
    >
      <div className="text-[10px] text-zinc-600">
        {d.mode === 'human_approval'
          ? 'Requires human approval'
          : `Threshold: ${d.threshold}`}
      </div>
    </NodeShell>
  )
}

export function OutputNode({ data: d, selected }: NodeProps<Node<OutputNodeData>>) {
  return (
    <NodeShell
      icon={<FileText size={14} />}
      title={d.label}
      subtitle="OUTPUT"
      state={d.state}
      hasOutput={false}
      selected={selected}
      accent="#64748b"
    >
      {d.output && (
        <div className="text-[10px] text-zinc-600 line-clamp-3">
          {d.output.slice(0, 160)}
          {d.output.length > 160 && '…'}
        </div>
      )}
    </NodeShell>
  )
}
