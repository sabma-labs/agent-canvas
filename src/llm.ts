import { invoke } from '@tauri-apps/api/core'
import { useStore } from './store'
import { isTauri } from './util'

export interface LLMResponse {
  text: string
  tokens: number
  cost: number
}

// Approximate pricing per 1M tokens (input+output blended).
const MODEL_PRICES: Record<string, number> = {
  'gpt-4o-mini': 0.3,
  'gpt-4o': 5.0,
  'claude-haiku-4-5': 1.0,
  'claude-sonnet-4-6': 5.0,
  'qwen-2.5-7b': 0.1,
  'deepseek-v4-flash': 0.28,
  'deepseek-v4-pro': 0.87,
  // Deprecated aliases kept for backward compatibility.
  'deepseek-chat': 0.28,
  'deepseek-reasoner': 0.28,
  'gemini-1.5-flash': 0.2,
  'gemini-1.5-pro': 3.5,
}

function resolveModelForRequest(
  model: string,
  deepseekThinkingMode: 'default' | 'thinking' | 'non-thinking',
): string {
  if (model !== 'deepseek-v4-flash') return model
  // DeepSeek maps deprecated aliases to flash modes; use that mapping when
  // users explicitly pick a mode.
  if (deepseekThinkingMode === 'thinking') return 'deepseek-reasoner'
  if (deepseekThinkingMode === 'non-thinking') return 'deepseek-chat'
  return model
}

export async function callLLM(
  model: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<LLMResponse> {
  const { settings } = useStore.getState()
  const requestModel = resolveModelForRequest(model, settings.deepseekThinkingMode)
  const isClaude = requestModel.startsWith('claude')
  const isDeepSeek = requestModel.startsWith('deepseek')
  const isGemini = requestModel.startsWith('gemini')

  // Tauri desktop: route through Rust to avoid the WebKit CORS lockdown on
  // common model APIs from the localhost dev origin.
  // Direct mode (your own API key) only — proxy mode in Tauri makes no sense
  // since we have no Worker to talk to in the local-only flow.
  if (isTauri() && settings.apiMode !== 'proxy') {
    if (!settings.apiKey) throw new Error('API key not configured')
    const res = await invoke<{ text: string; tokens: number }>('llm_call', {
      provider: isClaude
        ? 'anthropic'
        : isDeepSeek
          ? 'deepseek'
          : isGemini
            ? 'gemini'
            : 'openai',
      apiKey: settings.apiKey,
      model: requestModel,
      system: systemPrompt,
      user: userPrompt,
    })
    const price = MODEL_PRICES[model] ?? MODEL_PRICES[requestModel] ?? 1.0
    const cost = (res.tokens / 1_000_000) * price
    return { text: res.text, tokens: res.tokens, cost }
  }

  let url: string
  let headers: Record<string, string> = { 'Content-Type': 'application/json' }
  let body: unknown

  if (settings.apiMode === 'proxy') {
    if (!settings.proxyUrl) throw new Error('Proxy URL not configured')
    url = settings.proxyUrl
    if (settings.proxyToken) headers['X-Workshop-Token'] = settings.proxyToken
    body = { model: requestModel, system: systemPrompt, user: userPrompt }
  } else {
    if (!settings.apiKey) throw new Error('API key not configured')
    if (isClaude) {
      url = 'https://api.anthropic.com/v1/messages'
      headers['x-api-key'] = settings.apiKey
      headers['anthropic-version'] = '2023-06-01'
      headers['anthropic-dangerous-direct-browser-access'] = 'true'
      body = {
        model: requestModel,
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }
    } else if (isDeepSeek) {
      url = 'https://api.deepseek.com/chat/completions'
      headers['Authorization'] = `Bearer ${settings.apiKey}`
      body = {
        model: requestModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }
    } else if (isGemini) {
      url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(requestModel)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`
      body = {
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
      }
    } else {
      url = 'https://api.openai.com/v1/chat/completions'
      headers['Authorization'] = `Bearer ${settings.apiKey}`
      body = {
        model: requestModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }
    }
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`LLM call failed (${res.status}): ${errText.slice(0, 200)}`)
  }

  const data = await res.json()

  let text = ''
  let tokens = 0

  if (settings.apiMode === 'proxy') {
    text = data.text || data.content || ''
    tokens = data.tokens || 0
  } else if (isClaude) {
    text = data.content?.[0]?.text || ''
    tokens = (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0)
  } else if (isGemini) {
    text =
      data.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('') || ''
    tokens =
      data.usageMetadata?.totalTokenCount ||
      (data.usageMetadata?.promptTokenCount || 0) +
        (data.usageMetadata?.candidatesTokenCount || 0)
  } else {
    text = data.choices?.[0]?.message?.content || ''
    tokens =
      data.usage?.total_tokens ||
      (data.usage?.prompt_tokens || 0) + (data.usage?.completion_tokens || 0)
  }

  const price = MODEL_PRICES[model] ?? MODEL_PRICES[requestModel] ?? 1.0
  const cost = (tokens / 1_000_000) * price

  return { text, tokens, cost }
}

// DuckDuckGo Instant Answer API — no key needed.
export async function webSearch(query: string): Promise<string> {
  try {
    const res = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1`,
    )
    const data = await res.json()
    const abstract = data.AbstractText || ''
    const related = (data.RelatedTopics || [])
      .slice(0, 5)
      .map((t: { Text?: string }) => t.Text)
      .filter(Boolean)
      .join('\n')
    return [abstract, related].filter(Boolean).join('\n\n') || `(no results for "${query}")`
  } catch (e) {
    return `(search failed: ${(e as Error).message})`
  }
}

export async function urlFetch(url: string): Promise<string> {
  try {
    const target = url.startsWith('http') ? url : `https://${url}`
    // Use a public read-only proxy to bypass CORS in the browser.
    const proxied = `https://r.jina.ai/${target}`
    const res = await fetch(proxied)
    const text = await res.text()
    return text.slice(0, 4000)
  } catch (e) {
    return `(fetch failed: ${(e as Error).message})`
  }
}
