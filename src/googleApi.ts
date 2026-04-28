import { invoke } from '@tauri-apps/api/core'
import { useStore } from './store'
import { isTauri } from './util'
import type {
  GoogleStatus,
  GmailMessageMeta,
  GmailMessage,
  GmailDraftPayload,
  GmailLabelsModifyPayload,
  CalendarEvent,
  CalendarEventCreatePayload,
} from './apiTypes'

export type {
  GoogleStatus,
  GmailMessageMeta,
  GmailMessage,
  GmailDraftPayload,
  GmailLabelsModifyPayload,
  CalendarEvent,
  CalendarEventCreatePayload,
}

async function tauriInvoke<T>(
  cmd: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  return (await invoke(cmd, args)) as T
}

function proxyBase(): string {
  const { settings } = useStore.getState()
  if (settings.apiMode !== 'proxy' || !settings.proxyUrl) {
    throw new Error('proxy mode required for Google integration on web')
  }
  return settings.proxyUrl.replace(/\/$/, '')
}

function workshopToken(): string {
  const { settings } = useStore.getState()
  if (!settings.proxyToken) throw new Error('workshop token not set')
  return settings.proxyToken
}

async function webCall<T>(path: string, body?: unknown): Promise<T> {
  const method = body !== undefined ? 'POST' : 'GET'
  const init: RequestInit = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Workshop-Token': workshopToken(),
    },
  }
  if (body !== undefined) init.body = JSON.stringify(body)
  const res = await fetch(`${proxyBase()}${path}`, init)
  if (!res.ok) {
    let detail = ''
    try {
      const j = await res.json()
      detail = (j as { error?: string }).error || JSON.stringify(j)
    } catch {
      detail = await res.text()
    }
    throw new Error(`${path} ${res.status}: ${detail.slice(0, 240)}`)
  }
  return (await res.json()) as T
}

export async function getGoogleStatus(): Promise<GoogleStatus> {
  if (isTauri()) return tauriInvoke<GoogleStatus>('google_oauth_status')
  return webCall<GoogleStatus>('/oauth/google/status')
}

export async function startGoogleOAuth(): Promise<void> {
  if (isTauri()) {
    const { settings } = useStore.getState()
    const clientId = (settings.googleDesktopClientId || '').trim()
    const clientSecret = (settings.googleDesktopClientSecret || '').trim()
    if (!clientId) throw new Error('Google OAuth Client ID required')
    if (!clientSecret) throw new Error('Google OAuth Client Secret required')
    await tauriInvoke<void>('google_oauth_start', { clientId, clientSecret })
    return
  }
  const url = `${proxyBase()}/oauth/google/start?token=${encodeURIComponent(workshopToken())}`
  window.location.assign(url)
}

export async function disconnectGoogle(): Promise<void> {
  if (isTauri()) {
    await tauriInvoke<void>('google_oauth_disconnect')
    return
  }
  await webCall('/oauth/google/disconnect', {})
}

export async function gmailSearch(
  query: string,
  maxResults = 10,
): Promise<GmailMessageMeta[]> {
  if (isTauri()) {
    const r = await tauriInvoke<{ messages: GmailMessageMeta[] }>('gmail_search', {
      query,
      maxResults,
    })
    return r.messages
  }
  const r = await webCall<{ messages: GmailMessageMeta[] }>('/gmail/search', {
    query,
    maxResults,
  })
  return r.messages
}

export async function gmailGet(messageId: string): Promise<GmailMessage> {
  if (isTauri()) return tauriInvoke<GmailMessage>('gmail_get', { messageId })
  return webCall<GmailMessage>('/gmail/get', { messageId })
}

export async function gmailDraft(p: GmailDraftPayload) {
  if (isTauri())
    return tauriInvoke<{ id: string; messageId?: string; threadId?: string }>(
      'gmail_draft',
      { payload: p },
    )
  return webCall<{ id: string; messageId?: string; threadId?: string }>(
    '/gmail/draft',
    p,
  )
}

export async function gmailLabelsCreate(name: string) {
  if (isTauri())
    return tauriInvoke<{ id: string; name: string }>('gmail_labels_create', { name })
  return webCall<{ id: string; name: string }>('/gmail/labels/create', { name })
}

export async function gmailLabelsModify(p: GmailLabelsModifyPayload) {
  if (isTauri())
    return tauriInvoke<{
      ok: boolean
      addedIds: string[]
      removedIds: string[]
    }>('gmail_labels_modify', { payload: p })
  return webCall<{ ok: boolean; addedIds: string[]; removedIds: string[] }>(
    '/gmail/labels/modify',
    p,
  )
}

export async function calendarEventsList(
  timeMin: string,
  timeMax: string,
  calendarId?: string,
) {
  if (isTauri())
    return tauriInvoke<{ events: CalendarEvent[] }>('calendar_events_list', {
      payload: { timeMin, timeMax, calendarId },
    })
  return webCall<{ events: CalendarEvent[] }>('/calendar/events/list', {
    timeMin,
    timeMax,
    calendarId,
  })
}

export async function calendarEventsCreate(p: CalendarEventCreatePayload) {
  if (isTauri())
    return tauriInvoke<{ id: string; htmlLink: string; status: string }>(
      'calendar_events_create',
      { payload: p },
    )
  return webCall<{ id: string; htmlLink: string; status: string }>(
    '/calendar/events/create',
    p,
  )
}

