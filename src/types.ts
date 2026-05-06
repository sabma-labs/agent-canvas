import { Node, Edge } from '@xyflow/react'

export type NodeState = 'idle' | 'running' | 'waiting' | 'error' | 'complete'

export type NodeKind =
  | 'input'
  | 'file_input'
  | 'agent'
  | 'tool'
  | 'parallel'
  | 'router'
  | 'gate'
  | 'output'

// Tool IDs are loaded from src/tools/catalog.json at runtime.
// Keep this open to allow adding tools via config without touching this file.
export type ToolType = string

export interface BaseNodeData {
  label: string
  state: NodeState
  output?: string
  error?: string
  duration?: number
  tokens?: number
  cost?: number
  [key: string]: unknown
}

export interface InputNodeData extends BaseNodeData {
  kind: 'input'
  value: string
}

export interface FileInputNodeData extends BaseNodeData {
  kind: 'file_input'
  fileName?: string
  mimeType?: string
  fileSize?: number
  fileCategory?: 'image' | 'pdf' | 'unknown'
  fileDataUrl?: string
}

export interface AgentNodeData extends BaseNodeData {
  kind: 'agent'
  role: string
  model: string
  systemPrompt: string
  userPromptTemplate: string
}

export interface ToolNodeData extends BaseNodeData {
  kind: 'tool'
  toolType: ToolType
  /** Static parameters merged with the upstream input at execution time. */
  params?: Record<string, unknown>
}

export interface ParallelNodeData extends BaseNodeData {
  kind: 'parallel'
}

export interface RouterNodeData extends BaseNodeData {
  kind: 'router'
  routes: string[]
  decisionPrompt: string
  model: string
  selectedRoute?: string
}

export interface GateNodeData extends BaseNodeData {
  kind: 'gate'
  mode: 'human_approval' | 'confidence_threshold'
  threshold: number
  message: string
  resolved?: 'approved' | 'rejected'
}

export interface OutputNodeData extends BaseNodeData {
  kind: 'output'
}

export type FlowNodeData =
  | InputNodeData
  | FileInputNodeData
  | AgentNodeData
  | ToolNodeData
  | ParallelNodeData
  | RouterNodeData
  | GateNodeData
  | OutputNodeData

export type FlowNode = Node<FlowNodeData>
export type FlowEdge = Edge & { animated?: boolean }

export interface RunMetrics {
  totalMs: number
  totalTokens: number
  totalCost: number
}
