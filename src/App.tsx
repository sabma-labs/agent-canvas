import { useEffect } from 'react'
import { Sidebar } from './components/Sidebar'
import { Inspector } from './components/Inspector'
import { Toolbar } from './components/Toolbar'
import { Canvas, GateModal } from './components/Canvas'
import { useStore } from './store'
import { TEMPLATES } from './templates'

export default function App() {
  const { loadWorkflow, nodes } = useStore()

  // Load from URL hash or default to first template
  useEffect(() => {
    const hash = window.location.hash
    if (hash.startsWith('#w=')) {
      try {
        const data = JSON.parse(decodeURIComponent(atob(hash.slice(3))))
        loadWorkflow(data.nodes, data.edges)
        return
      } catch (e) {
        console.error('Failed to load from URL:', e)
      }
    }
    // Default: load the first template so there's something to play with
    if (nodes.length === 0) {
      const t = TEMPLATES[0]
      loadWorkflow(
        t.nodes.map((n) => ({ ...n })),
        t.edges.map((e) => ({ ...e })),
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="flex h-screen w-screen bg-canvas-bg text-zinc-800">
      <Sidebar />
      <div className="flex-1 flex flex-col">
        <Toolbar />
        <div className="flex-1 flex">
          <Canvas />
          <Inspector />
        </div>
      </div>
      <GateModal />
    </div>
  )
}
