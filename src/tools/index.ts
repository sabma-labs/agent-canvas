import catalog from './catalog.json'

export interface ToolDefinition {
  id: string
  family: string
  optionLabel: string
  paletteLabel: string
  defaultNodeLabel: string
  subtitle: string
  inputHint: string
  icon: 'globe' | 'mail' | 'calendar' | 'send' | 'message_circle'
  color: string
  supportsParamsEditor: boolean
}

export const TOOL_LIST: ToolDefinition[] = catalog as ToolDefinition[]

export const TOOL_BY_ID: Record<string, ToolDefinition> = Object.fromEntries(
  TOOL_LIST.map((t) => [t.id, t]),
)

export const TOOL_FAMILIES = Array.from(new Set(TOOL_LIST.map((t) => t.family)))

export function getToolDefinition(toolType: string): ToolDefinition | undefined {
  return TOOL_BY_ID[toolType]
}

export function getToolLabel(toolType: string): string {
  return getToolDefinition(toolType)?.defaultNodeLabel || toolType
}

export function getToolSubtitle(toolType: string): string {
  return getToolDefinition(toolType)?.subtitle || String(toolType).toUpperCase()
}

export function getToolInputHint(toolType: string): string {
  return getToolDefinition(toolType)?.inputHint || 'tool input'
}

export const TOOL_IDS: Record<string, string> = Object.fromEntries(
  TOOL_LIST.map((t) => [t.id, t.id]),
)
