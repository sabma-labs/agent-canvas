import { invoke } from '@tauri-apps/api/core'
import { getErrorMessage, isTauri } from './util'

function requireTauri() {
  if (!isTauri()) throw new Error('Bookkeeping CSV export is currently desktop-only')
}

export interface CsvAppendOptions {
  baseDir?: string
  documentType?: 'receipt' | 'invoice'
}

export async function csvAppendRows(
  payload: Record<string, unknown>,
  options: CsvAppendOptions = {},
): Promise<unknown> {
  requireTauri()
  try {
    return (await invoke('csv_append_rows', {
      payload,
      baseDir: options.baseDir,
      documentType: options.documentType,
    })) as unknown
  } catch (error) {
    throw new Error(`csv_append_rows failed: ${getErrorMessage(error)}`)
  }
}
