import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, Trash2, TerminalSquare } from 'lucide-react'
import { useStore } from '../store'

function formatTs(ts: number): string {
  const d = new Date(ts)
  return d.toLocaleTimeString([], { hour12: false })
}

export function RuntimeConsole() {
  const { runtimeLogs, appendLog, clearLogs } = useStore()
  const [collapsed, setCollapsed] = useState(true)

  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      appendLog({
        level: 'error',
        message: `Window error: ${event.message}`,
      })
    }
    const onUnhandled = (event: PromiseRejectionEvent) => {
      const reason =
        typeof event.reason === 'string'
          ? event.reason
          : event.reason instanceof Error
          ? event.reason.message
          : JSON.stringify(event.reason)
      appendLog({
        level: 'error',
        message: `Unhandled rejection: ${reason}`,
      })
    }

    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onUnhandled)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onUnhandled)
    }
  }, [appendLog])

  const latest = runtimeLogs[runtimeLogs.length - 1]
  const logs = useMemo(() => runtimeLogs.slice(-120), [runtimeLogs])

  return (
    <div className="fixed right-3 bottom-3 z-[80]">
      {collapsed ? (
        <button
          type="button"
          className="relative flex h-10 w-10 items-center justify-center rounded-full border border-canvas-border bg-canvas-panel text-zinc-700 shadow-lg hover:text-zinc-900"
          onClick={() => setCollapsed(false)}
          title="Expand runtime console"
        >
          <TerminalSquare size={16} />
          {runtimeLogs.length > 0 && (
            <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-emerald-600 px-1 py-0.5 text-center text-[10px] font-semibold leading-none text-white">
              {Math.min(runtimeLogs.length, 99)}
            </span>
          )}
        </button>
      ) : (
        <div className="w-80 max-w-[calc(100vw-1.5rem)] rounded-lg border border-canvas-border bg-canvas-panel shadow-xl overflow-hidden">
          <div className="px-3 py-2 border-b border-canvas-border flex items-center justify-between gap-2">
            <button
              type="button"
              className="flex items-center gap-2 text-xs font-semibold text-zinc-700 hover:text-zinc-900"
              onClick={() => setCollapsed(true)}
              title="Collapse console"
            >
              <TerminalSquare size={14} />
              Runtime Console
              <span className="text-[10px] text-zinc-500">({runtimeLogs.length})</span>
              <ChevronDown size={14} />
            </button>

            <button
              type="button"
              className="p-1 rounded text-zinc-500 hover:text-red-600 hover:bg-red-500/10"
              onClick={clearLogs}
              title="Clear logs"
            >
              <Trash2 size={13} />
            </button>
          </div>

          <div className="px-3 py-2 text-[11px] text-zinc-600 truncate border-b border-canvas-border">
            {latest ? `${formatTs(latest.ts)} [${latest.level.toUpperCase()}] ${latest.message}` : 'No runtime logs yet'}
          </div>

          <div className="h-56 overflow-auto bg-black/85 text-zinc-100 text-[11px] font-mono leading-5 p-2">
            {logs.length === 0 && <div className="text-zinc-400">No runtime logs yet</div>}
            {logs.map((log) => (
              <div key={log.id} className="whitespace-pre-wrap break-words">
                <span className="text-zinc-400">{formatTs(log.ts)}</span>{' '}
                <span
                  className={
                    log.level === 'error'
                      ? 'text-red-300'
                      : log.level === 'warn'
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }
                >
                  [{log.level.toUpperCase()}]
                </span>{' '}
                {log.nodeId && <span className="text-cyan-300">({log.nodeId}) </span>}
                <span>{log.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
