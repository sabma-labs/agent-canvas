import { invoke } from '@tauri-apps/api/core'
import { useStore } from './store'
import { getErrorMessage, isTauri } from './util'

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

type OcrProvider = 'openai' | 'anthropic' | 'gemini'

function requireTauri() {
  if (!isTauri()) throw new Error('OCR is currently desktop-only')
}

function inferProvider(model: string): OcrProvider {
  if (model.startsWith('claude')) return 'anthropic'
  if (model.startsWith('gemini')) return 'gemini'
  return 'openai'
}

function inferProviderFromApiKey(apiKey: string): OcrProvider | null {
  const key = apiKey.trim()
  if (!key) return null
  // Google AI Studio keys usually start with AIza; OpenAI commonly starts with sk-.
  if (key.startsWith('AIza')) return 'gemini'
  if (key.startsWith('sk-ant-')) return 'anthropic'
  if (key.startsWith('sk-')) return 'openai'
  return null
}

function inferOcrModel(provider: OcrProvider, defaultModel: string): string {
  if (provider === 'anthropic') {
    return defaultModel.startsWith('claude') ? defaultModel : 'claude-sonnet-4-6'
  }
  if (provider === 'gemini') {
    return defaultModel.startsWith('gemini') ? defaultModel : 'gemini-2.5-flash'
  }
  return defaultModel.startsWith('gpt-') ? defaultModel : 'gpt-4o-mini'
}

function getOcrApiKey(provider: OcrProvider): string {
  const { settings } = useStore.getState()
  const providerSetting = settings.providers[provider]
  if (!providerSetting?.enabled) {
    throw new Error(`${provider} is disabled in Settings > Providers`)
  }
  const key = providerSetting.apiKey.trim() || settings.apiKey.trim()
  if (!key) throw new Error(`${provider} API key not configured`)
  return key
}

export async function ocrExtractText(
  payload: OcrExtractPayload,
  options: OcrExtractOptions = {},
): Promise<unknown> {
  requireTauri()
  const { settings } = useStore.getState()
  const legacyApiKey = settings.apiKey.trim()

  const provider =
    options.provider || inferProviderFromApiKey(legacyApiKey) || 'gemini'
  const model = options.model || inferOcrModel(provider, settings.defaultModel)
  const apiKey = getOcrApiKey(provider)

  if (
    !options.provider &&
    provider === 'openai' &&
    model.startsWith('gemini')
  ) {
    throw new Error(
      'OCR provider/model mismatch: model is Gemini but provider resolved to OpenAI. Set OCR Tool Params provider=gemini or update default model.',
    )
  }

  try {
    return (await invoke('ocr_extract_text', {
      provider,
      apiKey,
      model,
      payload,
    })) as unknown
  } catch (error) {
    throw new Error(`OCR ${provider}/${model} failed: ${getErrorMessage(error)}`)
  }
}
