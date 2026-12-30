/**
 * Utel IP telephony integration type definitions.
 * Docs: https://udocs.utel.uz/
 */

import type { Prisma } from "@prisma/client"
import { z } from "zod"

export type UtelApiResponseBody = Prisma.JsonValue | string | null

const INVALID_SUBDOMAIN = "Subdomain 2 tadan 64 tagacha harf va raqamdan iborat bo'lishi kerak"
const INVALID_EMAIL = "Email noto'g'ri"
const INVALID_PASSWORD = "Parol kamida 4 ta belgidan iborat bo'lishi kerak"

/** Ulash va tekshirish formalari uchun bitta qoida; xabarlar formada shu holicha ko'rinadi */
export const utelCredentialsSchema = z.object({
  subdomain: z.string({ error: INVALID_SUBDOMAIN }).regex(/^[a-z0-9]{2,64}$/i, INVALID_SUBDOMAIN),
  email: z.string({ error: INVALID_EMAIL }).email(INVALID_EMAIL),
  password: z.string({ error: INVALID_PASSWORD }).min(4, INVALID_PASSWORD),
})

export interface UtelLoginRequest {
  email: string
  password: string
}

export interface UtelLoginResponse {
  status: string
  code: number
  result: {
    access_token: string
  }
}

export const UTEL_WEBHOOK_CONFIG_EVENTS = [
  "call_started",
  "call_ended",
  "dial_started",
  "dial_answered",
  "dial_ended",
  "call_transferred",
  "call_saved",
] as const

export type UtelWebhookConfigEvent = (typeof UTEL_WEBHOOK_CONFIG_EVENTS)[number]

export const UTEL_WEBHOOK_EVENTS = [
  ...UTEL_WEBHOOK_CONFIG_EVENTS,
  "call_blind_transferred",
  "call_attended_transferred",
] as const

export type UtelWebhookEvent = (typeof UTEL_WEBHOOK_EVENTS)[number]

export interface UtelWebhookConfig {
  url: string
  call_started?: boolean
  call_ended?: boolean
  dial_started?: boolean
  dial_answered?: boolean
  dial_ended?: boolean
  call_transferred?: boolean
  call_saved?: boolean
}

export type UtelWebhookListResponse =
  | UtelWebhookConfig[]
  | { result?: UtelWebhookConfig[] | null; data?: UtelWebhookConfig[] | null }

export interface UtelCallHistoryFilters extends Record<string, string | number | undefined> {
  page?: number
  per_page?: number
  sort?: string
  "filter[src]"?: string
  "filter[dst]"?: string
  "filter[external_number]"?: string
  "filter[duration]"?: number
  "filter[conversation]"?: number
  "filter[type]"?: number
  "filter[status]"?: number
  "filter[from]"?: string
  "filter[to]"?: string
}

export interface UtelNumberName {
  number: number
  name: string
}

export interface UtelCallHistoryIntegration {
  name?: string | null
  value?: string | null
}

export interface UtelCallHistoryRecord {
  id: number
  call_id: string
  date_time: string
  src: string
  dst: string
  external_number: string | null
  duration: number
  conversation: number
  type: UtelNumberName
  status: UtelNumberName
  recorded_file_url: string | null
  integration?: UtelCallHistoryIntegration[]
}

export interface UtelCallHistoryResponse {
  data: UtelCallHistoryRecord[]
  meta: {
    current_page: number
    total: number
    per_page: number
    last_page: number
  }
  links?: {
    first: string | null
    last: string | null
    prev: string | null
    next: string | null
  }
}

export interface UtelCallerContext {
  number?: string | number | null
  name?: string | null
}

export interface UtelDialplanContext {
  context?: string | null
  exten?: string | number | null
  priority?: number | null
}

export interface UtelChannelContext {
  id?: string | null
  name?: string | null
  state?: string | null
  context?: string | null
  exten?: string | number | null
  caller?: UtelCallerContext | null
  dialplan?: UtelDialplanContext | null
  creationtime?: string | null
}

export interface UtelCallCdr {
  id?: string | null
  src?: string | number | null
  dst?: string | number | null
  caller?: string | number | null
  type?: string | number | UtelNumberName | null
  external_number?: string | number | null
  last_answered?: string | number | null
  started_at?: string | number | null
  answered_at?: string | number | null
  ended_at?: string | number | null
  duration?: string | number | null
  conversation?: string | number | null
  record_filename?: string | null
}

export interface UtelCallContext {
  id?: string | null
  uuid?: string | null
  src?: string | number | null
  dst?: string | number | null
  exten?: string | number | null
  extension?: string | number | null
  status?: string | null
  connected?: boolean | null
  transferred?: boolean | null
  cdr?: UtelCallCdr | null
}

export interface UtelWebhookDataBase {
  name: UtelWebhookEvent
  domain: string
  call?: UtelCallContext | null
  channel?: UtelChannelContext | null
  destChannel?: UtelChannelContext | null
}

export interface UtelCallStartedData extends UtelWebhookDataBase {
  name: "call_started"
}

export interface UtelDialStartedData extends UtelWebhookDataBase {
  name: "dial_started"
}

export interface UtelDialAnsweredData extends UtelWebhookDataBase {
  name: "dial_answered"
}

export interface UtelDialEndedData extends UtelWebhookDataBase {
  name: "dial_ended"
}

export interface UtelCallEndedData extends UtelWebhookDataBase {
  name: "call_ended"
}

export interface UtelCallSavedData extends UtelWebhookDataBase {
  name: "call_saved"
  call_history?: UtelCallHistoryRecord | null
}

export interface UtelBlindTransferData extends UtelWebhookDataBase {
  name: "call_blind_transferred"
  transferee?: UtelChannelContext | null
  to?: string | number | null
}

export interface UtelAttendedTransferData extends UtelWebhookDataBase {
  name: "call_attended_transferred"
  call_first?: UtelCallContext | null
  call_second?: UtelCallContext | null
  transferee?: UtelChannelContext | null
  target?: UtelChannelContext | null
}

export interface UtelLegacyTransferData extends UtelWebhookDataBase {
  name: "call_transferred"
  transferType?: "blind" | "attended" | string
  transferredFrom?: string | number | null
  transferredTo?: string | number | null
  transferee?: UtelChannelContext | null
  target?: UtelChannelContext | null
}

export type UtelWebhookData =
  | UtelCallStartedData
  | UtelDialStartedData
  | UtelDialAnsweredData
  | UtelDialEndedData
  | UtelCallEndedData
  | UtelCallSavedData
  | UtelBlindTransferData
  | UtelAttendedTransferData
  | UtelLegacyTransferData

export interface UtelWebhookPayload {
  time: string
  data: UtelWebhookData
}

export interface UtelConnectionTestResult {
  ok: boolean
  error?: string
  token?: string
  user?: Prisma.JsonValue
}

export interface UtelPsUserResource {
  id: number | string
  number?: string | number | null
  extension?: string | number | null
  username?: string | number | null
  password?: string | null
  title?: string | null
  state?: string | string[] | null
  name?: string | null
  first_name?: string | null
  last_name?: string | null
  email?: string | null
  reachable?: boolean | null
  active?: boolean | null
}

export type UtelPsUserListResponse =
  | UtelPsUserResource[]
  | {
      data?: UtelPsUserResource[]
      result?: UtelPsUserResource[]
    }

export class UtelApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly responseBody?: Prisma.JsonValue | string | null,
  ) {
    super(message)
    this.name = "UtelApiError"
  }
}

/** Login/parol rad etilgandagina akkaunt "error" bo'ladi; tarmoq xatosi yoki limit vaqtinchalik. */
export function isRejectedUtelLogin(error: unknown): boolean {
  return error instanceof UtelApiError && [400, 401, 403, 422].includes(error.statusCode)
}
