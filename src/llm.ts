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
}

export async function callLLM(
  model: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<LLMResponse> {
  const { settings } = useStore.getState()
  const isClaude = model.startsWith('claude')

  // Tauri desktop: route through Rust to avoid the WebKit CORS lockdown on
  // api.openai.com / api.anthropic.com from the localhost dev origin.
  // Direct mode (your own API key) only — proxy mode in Tauri makes no sense
  // since we have no Worker to talk to in the local-only flow.
  if (isTauri() && settings.apiMode !== 'proxy') {
    if (!settings.apiKey) throw new Error('API key not configured')
    const res = await invoke<{ text: string; tokens: number }>('llm_call', {
      provider: isClaude ? 'anthropic' : 'openai',
      apiKey: settings.apiKey,
      model,
      system: systemPrompt,
      user: userPrompt,
    })
    const price = MODEL_PRICES[model] ?? 1.0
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
    body = { model, system: systemPrompt, user: userPrompt }
  } else {
    if (!settings.apiKey) throw new Error('API key not configured')
    if (isClaude) {
      url = 'https://api.anthropic.com/v1/messages'
      headers['x-api-key'] = settings.apiKey
      headers['anthropic-version'] = '2023-06-01'
      headers['anthropic-dangerous-direct-browser-access'] = 'true'
      body = {
        model,
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }
    } else {
      url = 'https://api.openai.com/v1/chat/completions'
      headers['Authorization'] = `Bearer ${settings.apiKey}`
      body = {
        model,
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
  } else {
    text = data.choices?.[0]?.message?.content || ''
    tokens = data.usage?.total_tokens || 0
  }

  const price = MODEL_PRICES[model] ?? 1.0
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
