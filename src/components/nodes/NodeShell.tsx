import { ReactNode } from 'react'
import { Handle, Position } from '@xyflow/react'
import { NodeState } from '../../types'

const stateColor: Record<NodeState, string> = {
  idle: '#71717a',
  running: '#7c6fff',
  waiting: '#f59e0b',
  error: '#ef4444',
  complete: '#10b981',
}

const stateLabel: Record<NodeState, string> = {
  idle: 'Idle',
  running: 'Running',
  waiting: 'Waiting',
  error: 'Error',
  complete: 'Done',
}

interface Props {
  icon: ReactNode
  title: string
  subtitle?: string
  state: NodeState
  hasInput?: boolean
  hasOutput?: boolean
  outputHandles?: string[]
  selected?: boolean
  children?: ReactNode
  accent?: string
}

export function NodeShell({
  icon,
  title,
  subtitle,
  state,
  hasInput = true,
  hasOutput = true,
  outputHandles,
  selected,
  children,
  accent = '#7c6fff',
}: Props) {
  return (
    <div
      className={`rounded-xl border bg-canvas-panel shadow-sm transition ${
        state === 'running' ? 'state-running' : ''
      }`}
      style={{
        width: 240,
        borderColor: selected ? accent : '#e4e4e7',
        borderWidth: selected ? 2 : 1,
      }}
    >
      {hasInput && (
        <Handle
          type="target"
          position={Position.Left}
          style={{ background: '#a1a1aa', border: '2px solid #ffffff' }}
        />
      )}

      <div
        className="flex items-center gap-2 px-3 py-2 border-b rounded-t-xl"
        style={{ borderColor: '#e4e4e7', background: `${accent}14` }}
      >
        <div style={{ color: accent }}>{icon}</div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-zinc-800 truncate">{title}</div>
          {subtitle && (
            <div className="text-[10px] text-zinc-500 truncate uppercase tracking-wide">
              {subtitle}
            </div>
          )}
        </div>
        <div
          className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium"
          style={{
            background: `${stateColor[state]}22`,
            color: stateColor[state],
          }}
        >
          <div
            className="w-1.5 h-1.5 rounded-full"
            style={{ background: stateColor[state] }}
          />
          {stateLabel[state]}
        </div>
      </div>

      {children && <div className="px-3 py-2 text-xs text-zinc-600">{children}</div>}

      {hasOutput && !outputHandles && (
        <Handle
          type="source"
          position={Position.Right}
          style={{ background: '#a1a1aa', border: '2px solid #ffffff' }}
        />
      )}
      {outputHandles?.map((h, i) => (
        <Handle
          key={h}
          id={h}
          type="source"
          position={Position.Right}
          style={{
            top: `${40 + i * 22}px`,
            background: '#a1a1aa',
            border: '2px solid #ffffff',
          }}
        />
      ))}
    </div>
  )
}
