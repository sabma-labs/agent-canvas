import { Node, NodeProps } from '@xyflow/react'
import { Play } from 'lucide-react'
import { NodeShell } from './NodeShell'
import { InputNodeData } from '../../types'

export function InputNode({ data: d, selected }: NodeProps<Node<InputNodeData>>) {
  return (
    <NodeShell
      icon={<Play size={14} />}
      title={d.label}
      subtitle="INPUT"
      state={d.state}
      hasInput={false}
      selected={selected}
      accent="#10b981"
    >
      <div className="text-xs truncate text-zinc-600">
        {d.value || <span className="italic text-zinc-400">Click to set value</span>}
      </div>
    </NodeShell>
  )
}
