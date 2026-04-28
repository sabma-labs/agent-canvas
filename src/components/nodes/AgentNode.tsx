import { Node, NodeProps } from '@xyflow/react'
import { Bot } from 'lucide-react'
import { NodeShell } from './NodeShell'
import { AgentNodeData } from '../../types'

export function AgentNode({ data: d, selected }: NodeProps<Node<AgentNodeData>>) {
  return (
    <NodeShell
      icon={<Bot size={14} />}
      title={d.label}
      subtitle={d.role}
      state={d.state}
      selected={selected}
      accent="#7c6fff"
    >
      <div className="space-y-1">
        <div className="text-[10px] text-zinc-500 uppercase tracking-wide">Model</div>
        <div className="text-xs font-mono text-zinc-700 truncate">{d.model}</div>
        {d.tokens !== undefined && (
          <div className="text-[10px] text-zinc-500 pt-1 border-t border-canvas-border mt-1">
            {d.tokens} tok · ${d.cost?.toFixed(4)} · {d.duration?.toFixed(0)}ms
          </div>
        )}
        {d.error && (
          <div className="text-[10px] text-red-500 truncate mt-1">{d.error}</div>
        )}
      </div>
    </NodeShell>
  )
}
