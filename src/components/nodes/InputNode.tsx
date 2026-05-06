import { Node, NodeProps } from '@xyflow/react'
import { Play } from 'lucide-react'
import { NodeShell } from './NodeShell'
import { InputNodeData, FileInputNodeData } from '../../types'

export function InputNode({
  data: d,
  selected,
}: NodeProps<Node<InputNodeData | FileInputNodeData>>) {
  if (d.kind === 'file_input') {
    const subtitle =
      d.fileCategory === 'image'
        ? 'FILE INPUT · IMAGE'
        : d.fileCategory === 'pdf'
        ? 'FILE INPUT · PDF'
        : 'FILE INPUT'

    return (
      <NodeShell
        icon={<Play size={14} />}
        title={d.label}
        subtitle={subtitle}
        state={d.state}
        hasInput={false}
        selected={selected}
        accent="#16a34a"
      >
        <div className="text-xs text-zinc-600">
          {d.fileName ? (
            <>
              <div className="truncate" title={d.fileName}>
                {d.fileName}
              </div>
              {typeof d.fileSize === 'number' && d.fileSize > 0 && (
                <div className="text-[10px] text-zinc-500 mt-0.5">
                  {(d.fileSize / 1024).toFixed(1)} KB
                </div>
              )}
            </>
          ) : (
            <span className="italic text-zinc-400">Click to upload a local file</span>
          )}
        </div>
      </NodeShell>
    )
  }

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
