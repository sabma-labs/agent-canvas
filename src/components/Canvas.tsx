import { useCallback, useEffect, useRef } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  useReactFlow,
  NodeTypes,
  BackgroundVariant,
} from '@xyflow/react'
import { useStore } from '../store'
import { FlowNodeData, NodeKind, ToolType } from '../types'

const TOOL_LABELS: Record<ToolType, string> = {
  web_search: 'Web Search',
  url_fetch: 'URL Fetch',
  gmail_search: 'Gmail Search',
  gmail_get: 'Gmail Get',
  gmail_draft: 'Gmail Draft',
  gmail_labels_create: 'Create Label',
  gmail_labels_modify: 'Modify Labels',
  calendar_events_list: 'Calendar List',
  calendar_events_create: 'Calendar Create',
  telegram_send_message: 'Telegram Send',
  telegram_get_updates: 'Telegram Updates',
  telegram_send_photo: 'Telegram Photo',
  whatsapp_send_message: 'WhatsApp Send',
  whatsapp_get_inbox: 'WhatsApp Inbox',
}
import { InputNode } from './nodes/InputNode'
import { AgentNode } from './nodes/AgentNode'
import {
  ToolNode,
  ParallelNode,
  RouterNode,
  GateNode,
  OutputNode,
} from './nodes/OtherNodes'

const nodeTypes: NodeTypes = {
  input: InputNode,
  agent: AgentNode,
  tool: ToolNode,
  parallel: ParallelNode,
  router: RouterNode,
  gate: GateNode,
  output: OutputNode,
}

function CanvasInner() {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const { screenToFlowPosition } = useReactFlow()

  const {
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNode,
    setSelected,
  } = useStore()

  const handleDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault()
      const dt = event.dataTransfer
      if (!dt) return
      const types = Array.from(dt.types)
      const raw = dt.getData('text/plain') || dt.getData('application/reactflow')
      console.log('[canvas] drop fired. types=%o, raw=%o', types, raw)
      if (!raw) {
        console.warn('[canvas] drop had empty payload')
        return
      }
      const [kindStr, toolTypeStr] = raw.split('|')
      const kind = kindStr as NodeKind
      const toolType = (toolTypeStr || null) as ToolType | null
      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY })
      const overrides: Partial<FlowNodeData> | undefined =
        kind === 'tool' && toolType
          ? ({ toolType, label: TOOL_LABELS[toolType], params: {} } as Partial<FlowNodeData>)
          : undefined
      addNode(kind, position, overrides)
    },
    [screenToFlowPosition, addNode],
  )

  // Bind native DOM drag-drop listeners with capture, so we run before any
  // child (e.g. ReactFlow's pane) potentially calls stopPropagation. React's
  // synthetic event delegation was getting swallowed somewhere downstream.
  useEffect(() => {
    const el = wrapperRef.current
    if (!el) return
    const onDragOver = (e: DragEvent) => {
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    }
    el.addEventListener('dragover', onDragOver, { capture: true })
    el.addEventListener('drop', handleDrop, { capture: true })
    return () => {
      el.removeEventListener('dragover', onDragOver, { capture: true } as EventListenerOptions)
      el.removeEventListener('drop', handleDrop, { capture: true } as EventListenerOptions)
    }
  }, [handleDrop])

  // Highlight running edges
  const styledEdges = edges.map((e) => {
    const src = nodes.find((n) => n.id === e.source)
    const tgt = nodes.find((n) => n.id === e.target)
    const running =
      src?.data.state === 'complete' && tgt?.data.state === 'running'
    return {
      ...e,
      animated: running,
      className: running ? 'running' : '',
    }
  })

  return (
    <div ref={wrapperRef} className="flex-1 h-full">
      <ReactFlow
        nodes={nodes}
        edges={styledEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeClick={(_, node) => setSelected(node.id)}
        onPaneClick={() => setSelected(null)}
        nodeTypes={nodeTypes}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} color="#d4d4d8" />
        <Controls />
        <MiniMap
          nodeColor={(n) => {
            const colors: Record<string, string> = {
              input: '#10b981',
              agent: '#7c6fff',
              tool: '#06b6d4',
              parallel: '#ec4899',
              router: '#f59e0b',
              gate: '#f97316',
              output: '#64748b',
            }
            return colors[n.type || 'agent'] || '#52525b'
          }}
          pannable
          zoomable
        />
      </ReactFlow>
    </div>
  )
}

export function Canvas() {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  )
}

export function GateModal() {
  const { pendingGate, updateNode } = useStore()
  if (!pendingGate) return null

  const decide = (decision: 'approved' | 'rejected') => {
    updateNode(pendingGate.nodeId, { resolved: decision } as Partial<
      import('../types').FlowNodeData
    >)
  }

  return (
    <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center">
      <div className="bg-canvas-panel border border-orange-400/50 rounded-lg w-[480px] p-5 shadow-xl">
        <div className="mb-3">
          <div className="text-sm font-semibold text-zinc-800">Governance Gate</div>
          <div className="text-[10px] text-zinc-500">
            Workflow paused for your review
          </div>
        </div>

        <div className="text-sm text-zinc-700 bg-canvas-bg border border-canvas-border rounded p-3 mb-4">
          {pendingGate.message}
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => decide('rejected')}
            className="flex-1 py-2 rounded border border-red-400/60 text-red-600 text-sm hover:bg-red-500/10"
          >
            Reject
          </button>
          <button
            onClick={() => decide('approved')}
            className="flex-1 py-2 rounded bg-green-500 text-white text-sm hover:bg-green-600"
          >
            Approve & Continue
          </button>
        </div>
      </div>
    </div>
  )
}
