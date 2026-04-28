import { invoke } from '@tauri-apps/api/core'
import { useStore } from './store'
import { isTauri } from './util'

function requireTauri() {
  if (!isTauri()) throw new Error('desktop-only tool')
}

function telegramToken(): string {
  const { settings } = useStore.getState()
  const t = (settings.telegramBotToken || '').trim()
  if (!t) throw new Error('Telegram bot token not set')
  return t
}

export interface TelegramSendPayload {
  chatId: string | number
  text: string
  parseMode?: 'Markdown' | 'HTML' | 'MarkdownV2'
  replyToMessageId?: number
}

export async function telegramSendMessage(p: TelegramSendPayload) {
  requireTauri()
  return invoke('telegram_send_message', {
    token: telegramToken(),
    payload: p,
  }) as Promise<unknown>
}

export interface TelegramGetUpdatesPayload {
  offset?: number
  limit?: number
  timeout?: number
}

export async function telegramGetUpdates(p: TelegramGetUpdatesPayload = {}) {
  requireTauri()
  return invoke('telegram_get_updates', {
    token: telegramToken(),
    payload: p,
  }) as Promise<unknown>
}

export interface TelegramSendPhotoPayload {
  chatId: string | number
  photo: string
  caption?: string
}

export async function telegramSendPhoto(p: TelegramSendPhotoPayload) {
  requireTauri()
  return invoke('telegram_send_photo', {
    token: telegramToken(),
    payload: p,
  }) as Promise<unknown>
}

function whatsappPort(): number {
  const { settings } = useStore.getState()
  return settings.whatsappSidecarPort || 51234
}

export interface WhatsAppStatus {
  connected: boolean
  user?: { id: string; name: string } | null
  qrPending?: boolean
  inboxSize?: number
}

export async function whatsappStatus(): Promise<WhatsAppStatus> {
  requireTauri()
  return invoke('whatsapp_status', { port: whatsappPort() }) as Promise<WhatsAppStatus>
}

export async function whatsappQr(): Promise<{ qr: string | null }> {
  requireTauri()
  return invoke('whatsapp_qr', { port: whatsappPort() }) as Promise<{
    qr: string | null
  }>
}

export async function whatsappLogin() {
  requireTauri()
  return invoke('whatsapp_login', { port: whatsappPort() })
}

export async function whatsappLogout() {
  requireTauri()
  return invoke('whatsapp_logout', { port: whatsappPort() })
}

export interface WhatsAppSendPayload {
  jid: string
  text: string
}

export async function whatsappSendMessage(p: WhatsAppSendPayload) {
  requireTauri()
  return invoke('whatsapp_send_message', {
    port: whatsappPort(),
    payload: p,
  }) as Promise<unknown>
}

export interface WhatsAppInboxPayload {
  since?: number
  limit?: number
  jid?: string
}

export async function whatsappGetInbox(p: WhatsAppInboxPayload = {}) {
  requireTauri()
  return invoke('whatsapp_get_inbox', {
    port: whatsappPort(),
    payload: p,
  }) as Promise<unknown>
}

