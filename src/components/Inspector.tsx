import { useStore } from '../store'
import { FlowNodeData, ToolNodeData, ToolType } from '../types'
import { Trash2 } from 'lucide-react'

const TOOL_INPUT_HINTS: Record<ToolType, string> = {
  web_search: 'search query',
  url_fetch: 'URL',
  gmail_search: 'Gmail search query',
  gmail_get: 'message ID, or JSON {messageId}',
  gmail_draft: 'JSON {to, subject, body, threadId?, inReplyTo?}',
  gmail_labels_create: 'label name',
  gmail_labels_modify: 'message ID, or JSON {messageId, addLabelNames?, removeLabelNames?}',
  calendar_events_list: 'JSON {timeMin, timeMax, calendarId?}',
  calendar_events_create: 'JSON {summary, start, end, attendees?, ...}',
  telegram_send_message: 'JSON {chatId, text, parseMode?, replyToMessageId?}',
  telegram_get_updates: 'JSON {offset?, limit?, timeout?} (optional)',
  telegram_send_photo: 'JSON {chatId, photo, caption?}',
  whatsapp_send_message: 'JSON {jid, text}',
  whatsapp_get_inbox: 'JSON {since?, limit?, jid?, includeFromOthers?} (optional)',
}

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
                <optgroup label="Web">
                  <option value="web_search">web_search (DuckDuckGo)</option>
                  <option value="url_fetch">url_fetch (read any URL)</option>
                </optgroup>
                <optgroup label="Gmail (requires Google connection)">
                  <option value="gmail_search">gmail_search · search messages</option>
                  <option value="gmail_get">gmail_get · fetch one message</option>
                  <option value="gmail_draft">gmail_draft · create draft</option>
                  <option value="gmail_labels_create">
                    gmail_labels_create · create label
                  </option>
                  <option value="gmail_labels_modify">
                    gmail_labels_modify · add/remove labels
                  </option>
                </optgroup>
                <optgroup label="Calendar (requires Google connection)">
                  <option value="calendar_events_list">
                    calendar_events_list · check time range
                  </option>
                  <option value="calendar_events_create">
                    calendar_events_create · create event
                  </option>
                </optgroup>
                <optgroup label="Telegram (requires Bot Token)">
                  <option value="telegram_send_message">
                    telegram_send_message
                  </option>
                  <option value="telegram_get_updates">
                    telegram_get_updates
                  </option>
                  <option value="telegram_send_photo">
                    telegram_send_photo
                  </option>
                </optgroup>
                <optgroup label="WhatsApp (requires sidecar + scan)">
                  <option value="whatsapp_send_message">
                    whatsapp_send_message
                  </option>
                  <option value="whatsapp_get_inbox">
                    whatsapp_get_inbox
                  </option>
                </optgroup>
              </select>
            </Field>
            <div className="text-[10px] text-zinc-500 italic leading-snug">
              {TOOL_INPUT_HINTS[(d as ToolNodeData).toolType]}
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
