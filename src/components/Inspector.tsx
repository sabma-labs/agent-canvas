import { useStore } from '../store'
import { FlowNodeData, ToolNodeData, ToolType } from '../types'
import { Trash2 } from 'lucide-react'
import { getToolInputHint, TOOL_FAMILIES, TOOL_LIST } from '../tools'

function Field({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1">
      <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
        {label}
      </div>
      {children}
    </div>
  )
}

const inputCls =
  'w-full bg-canvas-bg border border-canvas-border rounded px-2 py-1.5 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-canvas-accent focus:outline-none'

  return 'unknown'
export function Inspector() {
  const { nodes, selectedId, updateNode, deleteNode, runMetrics } = useStore()

  if (!selectedId) {
    return (
      <div className="w-80 bg-canvas-panel border-l border-canvas-border p-4">
        <div className="text-xs text-zinc-500 mb-4">
          Select a node to edit. Double-click a node to auto-open.
        </div>

        {runMetrics && (
          <div className="mt-4 p-3 rounded-lg border border-canvas-border bg-canvas-bg">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold mb-2">
              Last Run Metrics
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Metric label="Time" value={`${(runMetrics.totalMs / 1000).toFixed(1)}s`} />
              <Metric label="Tokens" value={runMetrics.totalTokens.toString()} />
              <Metric label="Cost" value={`$${runMetrics.totalCost.toFixed(4)}`} />
            </div>
          </div>
        )}
      </div>
    )
  }

  const node = nodes.find((n) => n.id === selectedId)
  if (!node) return null
  const d = node.data as FlowNodeData

  const set = (patch: Partial<FlowNodeData>) => updateNode(selectedId, patch)

  return (
    <div className="w-80 bg-canvas-panel border-l border-canvas-border flex flex-col">
      <div className="flex items-center justify-between p-3 border-b border-canvas-border">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
            {d.kind}
          </div>
          <div className="text-sm font-semibold text-zinc-800">{d.label}</div>
        </div>
        <button
          onClick={() => deleteNode(selectedId)}
          className="p-1.5 rounded hover:bg-red-500/10 text-zinc-500 hover:text-red-500"
          title="Delete node"
        >
          <Trash2 size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        <Field label="Label">
          <input
            className={inputCls}
            value={d.label}
            onChange={(e) => set({ label: e.target.value } as Partial<FlowNodeData>)}
          />
        </Field>

        {d.kind === 'input' && (
          <Field label="Value">
            <textarea
              className={inputCls}
              rows={6}
              value={(d as { value: string }).value}
              onChange={(e) => set({ value: e.target.value } as Partial<FlowNodeData>)}
            />
          </Field>
        )}

        {d.kind === 'agent' && (
          <>
            <Field label="Role">
              <input
                className={inputCls}
                value={(d as { role: string }).role}
                onChange={(e) => set({ role: e.target.value } as Partial<FlowNodeData>)}
              />
            </Field>
            <Field label="Model">
              <select
                className={inputCls}
                value={(d as { model: string }).model}
                onChange={(e) => set({ model: e.target.value } as Partial<FlowNodeData>)}
              >
                <option value="gpt-4o-mini">gpt-4o-mini (cheap, fast)</option>
                <option value="gpt-4o">gpt-4o (smart, pricey)</option>
                <option value="claude-haiku-4-5">claude-haiku-4-5</option>
                <option value="claude-sonnet-4-6">claude-sonnet-4-6</option>
                <option value="deepseek-v4-flash">deepseek-v4-flash</option>
                <option value="deepseek-v4-pro">deepseek-v4-pro</option>
                <option value="deepseek-chat">deepseek-chat (deprecated)</option>
                <option value="deepseek-reasoner">deepseek-reasoner (deprecated)</option>
                <option value="gemini-1.5-flash">gemini-1.5-flash</option>
                <option value="gemini-1.5-pro">gemini-1.5-pro</option>
              </select>
            </Field>
            <Field label="System Prompt · the agent's job description">
              <textarea
                className={inputCls}
                rows={5}
                value={(d as { systemPrompt: string }).systemPrompt}
                onChange={(e) =>
                  set({ systemPrompt: e.target.value } as Partial<FlowNodeData>)
                }
              />
            </Field>
            <Field label="User Prompt Template · use {{input}} for upstream output">
              <textarea
                className={inputCls}
                rows={4}
                value={(d as { userPromptTemplate: string }).userPromptTemplate}
                onChange={(e) =>
                  set({ userPromptTemplate: e.target.value } as Partial<FlowNodeData>)
                }
              />
            </Field>
          </>
        )}

        {d.kind === 'tool' && (
          <>
            <Field label="Tool Type">
              <select
                className={inputCls}
                value={(d as ToolNodeData).toolType}
                onChange={(e) =>
                  set({
                    toolType: e.target.value as ToolType,
                    params: {},
                  } as Partial<FlowNodeData>)
                }
              >
                {TOOL_FAMILIES.map((family) => (
                  <optgroup key={family} label={family}>
                    {TOOL_LIST.filter((t) => t.family === family).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.optionLabel}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </Field>
            <div className="text-[10px] text-zinc-500 italic leading-snug">
              {getToolInputHint((d as ToolNodeData).toolType)}
            </div>
            <ToolParamsEditor
              toolType={(d as ToolNodeData).toolType}
              params={(d as ToolNodeData).params || {}}
              onChange={(p) => set({ params: p } as Partial<FlowNodeData>)}
            />
          </>
        )}

        {d.kind === 'router' && (
          <>
            <Field label="Model">
              <select
                className={inputCls}
                value={(d as { model?: string }).model || 'gpt-4o-mini'}
                onChange={(e) => set({ model: e.target.value } as Partial<FlowNodeData>)}
              >
                <option value="gpt-4o-mini">gpt-4o-mini (cheap, fast)</option>
                <option value="gpt-4o">gpt-4o (smart, pricey)</option>
                <option value="claude-haiku-4-5">claude-haiku-4-5</option>
                <option value="claude-sonnet-4-6">claude-sonnet-4-6</option>
                <option value="deepseek-v4-flash">deepseek-v4-flash</option>
                <option value="deepseek-v4-pro">deepseek-v4-pro</option>
                <option value="deepseek-chat">deepseek-chat (deprecated)</option>
                <option value="deepseek-reasoner">deepseek-reasoner (deprecated)</option>
                <option value="gemini-1.5-flash">gemini-1.5-flash</option>
                <option value="gemini-1.5-pro">gemini-1.5-pro</option>
              </select>
            </Field>
            <Field label="Routes · comma separated">
              <input
                className={inputCls}
                value={(d as { routes: string[] }).routes.join(',')}
                onChange={(e) =>
                  set({
                    routes: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  } as Partial<FlowNodeData>)
                }
              />
            </Field>
            <Field label="Decision Prompt · use {{input}} and {{routes}}">
              <textarea
                className={inputCls}
                rows={4}
                value={(d as { decisionPrompt: string }).decisionPrompt}
                onChange={(e) =>
                  set({ decisionPrompt: e.target.value } as Partial<FlowNodeData>)
                }
              />
            </Field>
          </>
        )}

        {d.kind === 'gate' && (
          <>
            <Field label="Mode">
              <select
                className={inputCls}
                value={(d as { mode: string }).mode}
                onChange={(e) => set({ mode: e.target.value } as Partial<FlowNodeData>)}
              >
                <option value="human_approval">Human Approval</option>
                <option value="confidence_threshold">Confidence Threshold</option>
              </select>
            </Field>
            <Field label="Message shown to reviewer">
              <textarea
                className={inputCls}
                rows={3}
                value={(d as { message: string }).message}
                onChange={(e) => set({ message: e.target.value } as Partial<FlowNodeData>)}
              />
            </Field>
          </>
        )}

        {d.output && (
          <Field label="Last Output">
            <div className="bg-canvas-bg border border-canvas-border rounded p-2 text-xs text-zinc-700 max-h-48 overflow-y-auto whitespace-pre-wrap">
              {d.output}
            </div>
          </Field>
        )}

        {d.error && (
          <Field label="Error">
            <div className="bg-red-500/10 border border-red-500/30 rounded p-2 text-xs text-red-600">
              {d.error}
            </div>
          </Field>
        )}
      </div>
    </div>
  )
}

function ToolParamsEditor({
  toolType,
  params,
  onChange,
}: {
  toolType: ToolType
  params: Record<string, unknown>
  onChange: (p: Record<string, unknown>) => void
}) {
  if (toolType === 'gmail_search') {
    const max = (params.maxResults as number | undefined) ?? ''
    return (
      <Field label="Max Results (default 10, max 50)">
        <input
          type="number"
          className={inputCls}
          value={max}
          onChange={(e) =>
            onChange({
              ...params,
              maxResults: e.target.value ? Number(e.target.value) : undefined,
            })
          }
        />
      </Field>
    )
  }

  if (toolType === 'gmail_labels_modify') {
    const add = (params.addLabelNames as string[] | undefined) || []
    const rem = (params.removeLabelNames as string[] | undefined) || []
    const create =
      typeof params.createMissing === 'boolean' ? (params.createMissing as boolean) : true
    return (
      <>
        <Field label="Add Labels (comma-separated names)">
          <input
            className={inputCls}
            value={add.join(',')}
            placeholder="e.g. claude/processed,claude/cal-created"
            onChange={(e) =>
              onChange({
                ...params,
                addLabelNames: e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
          />
        </Field>
        <Field label="Remove Labels">
          <input
            className={inputCls}
            value={rem.join(',')}
            onChange={(e) =>
              onChange({
                ...params,
                removeLabelNames: e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
          />
        </Field>
        <label className="flex items-center gap-2 text-xs text-zinc-700">
          <input
            type="checkbox"
            checked={create}
            onChange={(e) => onChange({ ...params, createMissing: e.target.checked })}
          />
          Auto-create missing labels
        </label>
      </>
    )
  }

  if (toolType === 'whatsapp_send_message') {
    const jid = typeof params.jid === 'string' ? params.jid : ''
    const maxChars = typeof params.maxChars === 'number' ? params.maxChars : 280
    return (
      <>
        <Field label="Fixed JID (optional, auto-detect self if blank)">
          <input
            className={inputCls}
            value={jid}
            placeholder="e.g. 8613800000000@s.whatsapp.net (or leave blank)"
            onChange={(e) => onChange({ ...params, jid: e.target.value })}
          />
        </Field>
        <Field label="Max Chars (default 280)">
          <input
            type="number"
            className={inputCls}
            value={maxChars}
            onChange={(e) =>
              onChange({
                ...params,
                maxChars: e.target.value ? Number(e.target.value) : 280,
              })
            }
          />
        </Field>
      </>
    )
  }

  if (toolType === 'telegram_send_message') {
    const chatId =
      typeof params.chatId === 'string' || typeof params.chatId === 'number'
        ? String(params.chatId)
        : ''
    const parseMode =
      params.parseMode === 'Markdown' ||
      params.parseMode === 'HTML' ||
      params.parseMode === 'MarkdownV2'
        ? (params.parseMode as 'Markdown' | 'HTML' | 'MarkdownV2')
        : ''
    const maxChars = typeof params.maxChars === 'number' ? params.maxChars : 4096
    const autoDetect =
      typeof params.autoDetectChatId === 'boolean'
        ? (params.autoDetectChatId as boolean)
        : true

    return (
      <>
        <Field label="Fixed Chat ID (optional)">
          <input
            className={inputCls}
            value={chatId}
            placeholder="e.g. 123456789 or @channelusername"
            onChange={(e) => onChange({ ...params, chatId: e.target.value })}
          />
        </Field>
        <label className="flex items-center gap-2 text-xs text-zinc-700">
          <input
            type="checkbox"
            checked={autoDetect}
            onChange={(e) => onChange({ ...params, autoDetectChatId: e.target.checked })}
          />
          Auto-detect chat ID from latest Telegram updates
        </label>
        <Field label="Parse Mode (optional)">
          <select
            className={inputCls}
            value={parseMode}
            onChange={(e) =>
              onChange({
                ...params,
                parseMode: e.target.value || undefined,
              })
            }
          >
            <option value="">None</option>
            <option value="Markdown">Markdown</option>
            <option value="HTML">HTML</option>
            <option value="MarkdownV2">MarkdownV2</option>
          </select>
        </Field>
        <Field label="Max Chars (default 4096)">
          <input
            type="number"
            className={inputCls}
            value={maxChars}
            onChange={(e) =>
              onChange({
                ...params,
                maxChars: e.target.value ? Number(e.target.value) : 4096,
              })
            }
          />
        </Field>
      </>
    )
  }

  if (toolType === 'ocr_extract_text') {
    const provider =
      params.provider === 'openai' ||
      params.provider === 'anthropic' ||
      params.provider === 'gemini'
        ? (params.provider as 'openai' | 'anthropic' | 'gemini')
        : ''
    const model = typeof params.model === 'string' ? params.model : ''
    const mimeType = typeof params.mimeType === 'string' ? params.mimeType : ''
    const prompt =
      typeof params.prompt === 'string' && params.prompt.trim()
        ? params.prompt
        : 'Extract all readable text from this image. Keep line breaks and preserve ordering.'
    const maxChars = typeof params.maxChars === 'number' ? params.maxChars : 12000

    return (
      <>
        <Field label="Provider (optional)">
          <select
            className={inputCls}
            value={provider}
            onChange={(e) =>
              onChange({
                ...params,
                provider: e.target.value || undefined,
              })
            }
          >
            <option value="">Auto (follow default model family)</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="gemini">Gemini</option>
          </select>
        </Field>

        <Field label="Model Override (optional)">
          <input
            className={inputCls}
            value={model}
            placeholder="e.g. gpt-4o-mini / claude-sonnet-4-6 / gemini-1.5-flash"
            onChange={(e) => onChange({ ...params, model: e.target.value || undefined })}
          />
        </Field>

        <Field label="MIME Type Hint (optional)">
          <input
            className={inputCls}
            value={mimeType}
            placeholder="e.g. image/jpeg"
            onChange={(e) => onChange({ ...params, mimeType: e.target.value || undefined })}
          />
        </Field>

        <Field label="OCR Prompt">
          <textarea
            className={inputCls}
            rows={3}
            value={prompt}
            onChange={(e) => onChange({ ...params, prompt: e.target.value })}
          />
        </Field>

        <Field label="Max Chars (truncate output)">
          <input
            type="number"
            className={inputCls}
            value={maxChars}
            onChange={(e) =>
              onChange({
                ...params,
                maxChars: e.target.value ? Number(e.target.value) : undefined,
              })
            }
          />
        </Field>
      </>
    )
  }

  return null
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[9px] uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="text-sm font-mono text-zinc-800">{value}</div>
    </div>
  )
}
