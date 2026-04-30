import { invoke } from '@tauri-apps/api/core'
import { useStore } from './store'
import { isTauri } from './util'

export interface OcrExtractPayload {
  imageUrl?: string
  imageBase64?: string
  localPath?: string
  mimeType?: string
  prompt?: string
}

export interface OcrExtractOptions {
  provider?: 'openai' | 'anthropic' | 'gemini'
  model?: string
}

function requireTauri() {
  if (!isTauri()) throw new Error('OCR is currently desktop-only')
}

function inferProvider(model: string): 'openai' | 'anthropic' | 'gemini' {
  if (model.startsWith('claude')) return 'anthropic'
  if (model.startsWith('gemini')) return 'gemini'
  return 'openai'
}

function inferOcrModel(provider: 'openai' | 'anthropic' | 'gemini', defaultModel: string): string {
  if (provider === 'anthropic') {
    return defaultModel.startsWith('claude') ? defaultModel : 'claude-sonnet-4-6'
  }
  if (provider === 'gemini') {
    return defaultModel.startsWith('gemini') ? defaultModel : 'gemini-1.5-flash'
  }
  return defaultModel.startsWith('gpt-') ? defaultModel : 'gpt-4o-mini'
}

export async function ocrExtractText(
  payload: OcrExtractPayload,
  options: OcrExtractOptions = {},
): Promise<unknown> {
  requireTauri()
  const { settings } = useStore.getState()
  const apiKey = settings.apiKey.trim()
  if (!apiKey) throw new Error('API key not configured')

  const provider = options.provider || inferProvider(settings.defaultModel)
  const model = options.model || inferOcrModel(provider, settings.defaultModel)

  return invoke('ocr_extract_text', {
    provider,
    apiKey,
    model,
    payload,
  }) as Promise<unknown>
}
