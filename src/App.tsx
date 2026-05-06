import { useEffect, useState } from 'react'
import { Sidebar } from './components/Sidebar'
import { Inspector } from './components/Inspector'
import { Toolbar } from './components/Toolbar'
import { Canvas, GateModal } from './components/Canvas'
import { RuntimeConsole } from './components/RuntimeConsole'
import { FlowEdge, FlowNode } from './types'
import { useStore } from './store'

const WORKFLOW_CACHE_KEY = 'agentcanvas_workflow_v1'

function parseWorkflowFromStorage(raw: string | null):
  | { nodes: FlowNode[]; edges: FlowEdge[] }
  | null {
  if (!raw) return null
  try {
    const data = JSON.parse(raw) as { nodes?: unknown; edges?: unknown }
    if (Array.isArray(data.nodes) && Array.isArray(data.edges)) {
      return {
        nodes: data.nodes as FlowNode[],
        edges: data.edges as FlowEdge[],
      }
    }
  } catch {
    // Ignore malformed cache and start fresh.
  }
  return null
}

export default function App() {
  const { loadWorkflow, nodes, edges } = useStore()
  const [restored, setRestored] = useState(false)

  // Load workflow from URL hash when present.
  useEffect(() => {
    const hash = window.location.hash
    if (hash.startsWith('#w=')) {
      try {
        const data = JSON.parse(decodeURIComponent(atob(hash.slice(3))))
        loadWorkflow(data.nodes, data.edges)
        setRestored(true)
        return
      } catch (e) {
        console.error('Failed to load from URL:', e)
      }
    }

    const cached = parseWorkflowFromStorage(localStorage.getItem(WORKFLOW_CACHE_KEY))
    if (cached) {
      loadWorkflow(cached.nodes, cached.edges)
    }
    setRestored(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!restored) return
    try {
      localStorage.setItem(
        WORKFLOW_CACHE_KEY,
        JSON.stringify({ nodes, edges }),
      )
    } catch (e) {
      console.warn('Failed to cache workflow locally:', e)
    }
  }, [nodes, edges, restored])

  return (
    <div className="app-shell flex h-screen w-screen bg-canvas-bg text-[rgb(var(--text-primary))]">
      <div className="ambient-layer" aria-hidden="true">
        <span className="ambient-orb orb-a" />
        <span className="ambient-orb orb-b" />
        <span className="ambient-orb orb-c" />
        <span className="ambient-orb orb-d" />
      </div>

      <div className="app-content flex h-screen w-screen">
        <Sidebar />
        <div className="flex-1 flex flex-col">
          <Toolbar />
          <div className="flex-1 flex">
            <Canvas />
            <Inspector />
          </div>
        </div>
        <GateModal />
        <RuntimeConsole />
      </div>
    </div>
  )
}
