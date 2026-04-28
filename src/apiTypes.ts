// Wire-format types shared between the frontend and the Cloudflare Worker.

export interface GoogleStatus {
  connected: boolean
  email?: string
  scopes?: string
}

export interface GmailMessageMeta {
  id: string
  threadId: string
  from: string
  subject: string
  date: string
  snippet: string
  labelIds?: string[]
}

export interface GmailMessage extends GmailMessageMeta {
  to?: string
  body: string
  messageIdHeader?: string
}

export interface GmailDraftPayload {
  to: string
  subject: string
  body: string
  threadId?: string
  inReplyTo?: string
}

export interface GmailLabelsModifyPayload {
  messageId: string
  addLabelNames?: string[]
  removeLabelNames?: string[]
  createMissing?: boolean
}

export interface CalendarEvent {
  id: string
  summary: string
  start: { dateTime?: string; date?: string }
  end: { dateTime?: string; date?: string }
  htmlLink: string
}

export interface CalendarEventCreatePayload {
  calendarId?: string
  summary: string
  description?: string
  start: { dateTime: string; timeZone?: string }
  end: { dateTime: string; timeZone?: string }
  attendees?: Array<{ email: string }>
  location?: string
}
