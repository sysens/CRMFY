import { createHash, timingSafeEqual } from "node:crypto"

import { decryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { getWorkspacePhoneCountry, normalizePhone } from "@/lib/server/contacts"
import { broadcastConversationUpdated, broadcastRealtime } from "@/lib/server/realtime"
import { describeUtelCallMessage } from "@/lib/server/utel/payload"
import { resolveOrCreateContact } from "@/lib/server/utel/projection"
import { getWorkspaceSettings } from "@/lib/server/workspace-settings"
import { isValidPhoneInput, normalizePhoneNumber as normalizePhoneE164 } from "@/lib/shared/phone"
import { CallDirection, CallStatus, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { enqueueSipRecording, scheduleSipMissedCall } from "./sip-recording"
import { assertSafeOutboundUrl, OutboundUrlBlockedError } from "./ssrf-guard"
import {
  normalizeSipuniWebhook,
  originateSipuniCall,
  type SipuniWebhookInput,
} from "./sipuni.adapter"
import type {
  AsteriskAriCredentials,
  AsteriskAriSecrets,
  SipChannelAccountCredentials,
  SipChannelAccountSecrets,
  SipOriginateResult,
  SipPbxType,
  SipTrunkCountry,
  SipuniCredentials,
  SipuniSecrets,
  SipWebhookPayload,
} from "./sip.types"

const CALL_DIRECTION_OUT = "out"
const CALL_DIRECTION_IN = "in"
const CALL_MESSAGE_STATUS = "sent"
const PBX_REQUEST_TIMEOUT_MS = 15_000
const UZ_NATIONAL_NUMBER_LENGTH = 9
const NATIONAL_NUMBER_LENGTHS: Record<string, number> = { UZ: UZ_NATIONAL_NUMBER_LENGTH, TR: 10 }
// Sipuni navbatida keyingi operator telefoni darhol jiringlaydi; jiringlash uzoqroq davom etishi mumkin.
const MISSED_CALL_DELAY_MS = 60_000
const NEXT_OPERATOR_RING_MS = 3 * 60_000

type SipChannelAccountRecord = {
  id: string
  workspaceId: string
  name: string
  externalId: string | null
  accessTokenEncrypted: string
  status: string
  credentials: {
    pbxType?: string
    countryCode?: string
    phoneNumber?: string
    ariBaseUrl?: string
    ariApplication?: string
    endpointTemplate?: string
    callerId?: string | null
    sipuniUser?: string
    sipnumber?: string
    sipnumber2?: string | null
  } | null
}

type AsteriskAriChannelResponse = {
  id?: string
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "")
}

function isUzOrUnknownCountry(workspaceCountry: string | null | undefined): boolean {
  const country = workspaceCountry?.trim().toUpperCase()
  return !country || country === "UZ"
}

/**
 * Trunk mamlakatini aniqlaydi. "90" bilan boshlanishi o'zi Turkiya degani emas:
 * 9 xonali O'zbekiston milliy raqami (masalan 90 123 45 67 — UZ mobil) ham "90" bilan boshlanadi.
 * Turkiya faqat to'liq TR uzunligida (90 + 10 = 12 raqam) yoki workspace mamlakati TR bo'lsa.
 */
export function detectSipTrunkCountry(
  phoneNumber: string | null | undefined,
  workspaceCountry: string | null = null,
): SipTrunkCountry | null {
  const compact = (phoneNumber ?? "").replace(/\D/g, "")
  if (!compact) return null
  if (compact.startsWith("998") && compact.length === 12) return "UZ"
  if (compact.startsWith("90") && compact.length === 12) return "TR"
  if (compact.length === UZ_NATIONAL_NUMBER_LENGTH) {
    return isUzOrUnknownCountry(workspaceCountry) ? "UZ" : null
  }
  if (compact.startsWith("998")) return "UZ"
  if (compact.startsWith("90") && workspaceCountry?.trim().toUpperCase() === "TR") return "TR"
  return null
}

/**
 * Terish uchun E.164 raqam. 9 xonali raqam (TR milliy raqami 10 xonali) workspace mamlakati
 * UZ yoki noma'lum bo'lsa +998 bilan to'ldiriladi; qolganlari umumiy normalizator orqali.
 */
export function toSipDialNumber(rawPhone: string, workspaceCountry: string | null): string | null {
  const digits = rawPhone.replace(/\D/g, "")
  if (!digits) return null
  if (digits.length === UZ_NATIONAL_NUMBER_LENGTH && isUzOrUnknownCountry(workspaceCountry)) {
    return `+998${digits}`
  }
  return normalizePhoneE164(rawPhone, { defaultCountry: workspaceCountry })
}

function needsWorkspaceCountry(rawPhone: string): boolean {
  const trimmed = rawPhone.trim()
  const digits = trimmed.replace(/\D/g, "")
  const explicitInternational = trimmed.startsWith("+") || digits.startsWith("00")
  return !explicitInternational || digits.length === UZ_NATIONAL_NUMBER_LENGTH
}

async function resolveWorkspaceCountry(workspaceId: string): Promise<string | null> {
  try {
    const settings = await getWorkspaceSettings(workspaceId)
    return settings.country?.trim().toUpperCase() || null
  } catch (error) {
    logger.warn({ err: error, workspaceId }, "[sip] workspace country unavailable; using defaults")
    return null
  }
}

function secretsEqual(provided: string, expected: string): boolean {
  // sha256 digest'lar teng uzunlikda — timingSafeEqual uzunlikni ham sizdirmaydi.
  const providedDigest = createHash("sha256").update(provided, "utf8").digest()
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest()
  return timingSafeEqual(providedDigest, expectedDigest)
}

function resolveAccountCountry(credentials: SipChannelAccountRecord["credentials"]): SipTrunkCountry | null {
  if (credentials?.countryCode === "UZ" || credentials?.countryCode === "TR") {
    return credentials.countryCode
  }

  return detectSipTrunkCountry(credentials?.phoneNumber)
}

function resolvePbxType(credentials: SipChannelAccountRecord["credentials"]): SipPbxType {
  return credentials?.pbxType === "sipuni" ? "sipuni" : "asterisk_ari"
}

function parseCredentials(account: SipChannelAccountRecord): SipChannelAccountCredentials | null {
  const credentials = account.credentials
  if (!credentials || !credentials.phoneNumber) return null

  const countryCode = resolveAccountCountry(credentials)
  if (!countryCode) return null

  const pbxType = resolvePbxType(credentials)

  if (pbxType === "asterisk_ari") {
    if (!credentials.ariBaseUrl || !credentials.ariApplication || !credentials.endpointTemplate) {
      return null
    }
    return {
      pbxType: "asterisk_ari",
      countryCode,
      phoneNumber: credentials.phoneNumber,
      ariBaseUrl: normalizeBaseUrl(credentials.ariBaseUrl),
      ariApplication: credentials.ariApplication,
      endpointTemplate: credentials.endpointTemplate,
      callerId: credentials.callerId ?? null,
    }
  }

  if (!credentials.sipuniUser || !credentials.sipnumber) {
    return null
  }
  return {
    pbxType: "sipuni",
    countryCode,
    phoneNumber: credentials.phoneNumber,
    sipuniUser: credentials.sipuniUser,
    sipnumber: credentials.sipnumber,
    sipnumber2: credentials.sipnumber2 ?? null,
    callerId: credentials.callerId ?? null,
  }
}

function parseSecrets(
  account: SipChannelAccountRecord,
  pbxType: SipPbxType
): SipChannelAccountSecrets | null {
  try {
    const decrypted = decryptSecret(account.accessTokenEncrypted)
    const parsed = JSON.parse(decrypted) as Partial<AsteriskAriSecrets & SipuniSecrets>

    if (!parsed.webhookSecret) return null

    if (pbxType === "asterisk_ari") {
      if (!parsed.ariUsername || !parsed.ariPassword) return null
      return {
        ariUsername: parsed.ariUsername,
        ariPassword: parsed.ariPassword,
        webhookSecret: parsed.webhookSecret,
      }
    }

    if (!parsed.sipuniSecret) return null
    return {
      sipuniSecret: parsed.sipuniSecret,
      webhookSecret: parsed.webhookSecret,
    }
  } catch {
    return null
  }
}

function buildEndpoint(template: string, phoneNumber: string): string {
  const compactPhone = phoneNumber.replace(/\D/g, "")
  return template
    .replaceAll("{phone}", compactPhone)
    .replaceAll("{e164}", phoneNumber)
}

async function findSipAccount(input: {
  workspaceId: string
  accountId?: string
  countryCode?: SipTrunkCountry | null
}): Promise<SipChannelAccountRecord | null> {
  if (input.accountId) {
    const account = await prisma.channelAccount.findFirst({
      where: {
        id: input.accountId,
        workspaceId: input.workspaceId,
        provider: Provider.sip,
        status: "active",
      },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        externalId: true,
        accessTokenEncrypted: true,
        status: true,
        credentials: true,
      },
    })

    return account as SipChannelAccountRecord | null
  }

  const accounts = await prisma.channelAccount.findMany({
    where: {
      workspaceId: input.workspaceId,
      provider: Provider.sip,
      status: "active",
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      workspaceId: true,
      name: true,
      externalId: true,
      accessTokenEncrypted: true,
      status: true,
      credentials: true,
    },
  })

  const records = accounts as SipChannelAccountRecord[]
  if (!input.countryCode) return records[0] ?? null

  return (
    records.find((account) => resolveAccountCountry(account.credentials) === input.countryCode) ??
    records.find((account) => resolveAccountCountry(account.credentials) === null) ??
    null
  )
}

async function resolveCallTargetPhone(input: {
  workspaceId: string
  dealId?: string
  contactId?: string
  explicitPhone?: string | null
}): Promise<string | null> {
  // Xom (raw) raqam qaytariladi — mamlakatni hisobga olgan normalizatsiya originateSipCall'da.
  const hasDigits = (value: string | null | undefined): value is string => Boolean(value && /\d/.test(value))

  if (hasDigits(input.explicitPhone)) {
    return input.explicitPhone.trim()
  }

  if (input.contactId) {
    const contact = await prisma.contact.findFirst({
      where: { id: input.contactId, workspaceId: input.workspaceId, deletedAt: null },
      select: { phone: true },
    })

    const contactPhone = contact?.phone ?? null
    return hasDigits(contactPhone) ? contactPhone.trim() : null
  }

  if (!input.dealId) {
    return null
  }

  const deal = await prisma.deal.findFirst({
    where: { id: input.dealId, workspaceId: input.workspaceId, deletedAt: null },
    select: {
      contact: {
        select: {
          phone: true,
        },
      },
    },
  })

  const dealPhone = deal?.contact?.phone ?? null
  return hasDigits(dealPhone) ? dealPhone.trim() : null
}

async function originateAsteriskCall(input: {
  accountId: string
  workspaceId: string
  dealId?: string
  contactId?: string
  phoneNumber: string
  credentials: AsteriskAriCredentials
  secrets: AsteriskAriSecrets
}): Promise<SipOriginateResult> {
  const endpoint = buildEndpoint(input.credentials.endpointTemplate, input.phoneNumber)
  const url = new URL(`${input.credentials.ariBaseUrl}/ari/channels`)
  url.searchParams.set("endpoint", endpoint)
  url.searchParams.set("app", input.credentials.ariApplication)
  url.searchParams.set("timeout", "30")
  if (input.credentials.callerId) {
    url.searchParams.set("callerId", input.credentials.callerId)
  }
  const ariVariables: Record<string, string> = {
    CRMFY_WORKSPACE_ID: input.workspaceId,
    CRMFY_CHANNEL_ACCOUNT_ID: input.accountId,
  }
  if (input.dealId) {
    ariVariables.CRMFY_DEAL_ID = input.dealId
  }
  if (input.contactId) {
    ariVariables.CRMFY_CONTACT_ID = input.contactId
  }

  // SSRF: PBX manzili har chaqiruvdan oldin qayta tekshiriladi (DNS -> faqat public IP).
  let safeUrl: URL
  try {
    safeUrl = await assertSafeOutboundUrl(url)
  } catch (error) {
    const reason = error instanceof OutboundUrlBlockedError ? error.reason : "invalid_url"
    logger.warn({ accountId: input.accountId, reason }, "[sip] ARI base URL blocked by SSRF guard")
    return {
      success: false,
      accountId: input.accountId,
      reason: "pbx_request_failed",
      detail: "PBX manzili ruxsat etilmagan",
    }
  }

  const authHeader = Buffer.from(`${input.secrets.ariUsername}:${input.secrets.ariPassword}`).toString("base64")
  try {
    const response = await fetch(safeUrl, {
      method: "POST",
      headers: {
        Authorization: `Basic ${authHeader}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      // Asterisk kanal o'zgaruvchilarini faqat so'rov tanasidan o'qiydi.
      body: JSON.stringify({ variables: ariVariables }),
      redirect: "manual",
      signal: AbortSignal.timeout(PBX_REQUEST_TIMEOUT_MS),
    })

    if (!response.ok) {
      // Upstream javob tanasi mijozga qaytarilmaydi (SSRF orqali ichki ma'lumot sizishining oldini olish).
      const body = await response.text().catch(() => "")
      logger.warn(
        { accountId: input.accountId, status: response.status, body: body.slice(0, 300) },
        "[sip] Asterisk ARI originate rejected",
      )
      return {
        success: false,
        accountId: input.accountId,
        reason: "pbx_request_failed",
        detail: `PBX HTTP ${response.status}`,
      }
    }

    const body = (await response.json().catch(() => null)) as AsteriskAriChannelResponse | null
    return {
      success: true,
      accountId: input.accountId,
      externalCallId: body?.id ?? null,
      provider: "asterisk_ari",
    }
  } catch (error) {
    logger.warn({ err: error, accountId: input.accountId }, "[sip] Asterisk ARI originate failed")
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
    return {
      success: false,
      accountId: input.accountId,
      reason: "pbx_request_failed",
      detail: timedOut ? "PBX javob bermadi (timeout)" : "PBX bilan bog'lanib bo'lmadi",
    }
  }
}

export async function originateSipCall(input: {
  workspaceId: string
  dealId?: string
  contactId?: string
  phone?: string | null
  accountId?: string
}): Promise<SipOriginateResult> {
  const rawPhone = await resolveCallTargetPhone({
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    contactId: input.contactId,
    explicitPhone: input.phone,
  })
  if (!rawPhone) {
    return { success: false, accountId: null, reason: "phone_not_found" }
  }

  // Workspace mamlakati faqat mahalliy / noaniq (9 xonali) raqamlar uchun kerak.
  const workspaceCountry = needsWorkspaceCountry(rawPhone)
    ? await resolveWorkspaceCountry(input.workspaceId)
    : null
  const phoneNumber = toSipDialNumber(rawPhone, workspaceCountry)
  if (!phoneNumber) {
    return { success: false, accountId: null, reason: "phone_not_found" }
  }

  const targetCountry = detectSipTrunkCountry(phoneNumber, workspaceCountry)
  const account = await findSipAccount({
    workspaceId: input.workspaceId,
    accountId: input.accountId,
    countryCode: targetCountry,
  })
  if (!account) {
    return { success: false, accountId: null, reason: "sip_account_not_configured" }
  }

  const credentials = parseCredentials(account)
  if (!credentials) {
    return { success: false, accountId: account.id, reason: "sip_account_invalid" }
  }
  const secrets = parseSecrets(account, credentials.pbxType)
  if (!secrets) {
    return { success: false, accountId: account.id, reason: "sip_account_invalid" }
  }

  if (credentials.pbxType === "sipuni") {
    return originateSipuniCall({
      accountId: account.id,
      credentials,
      secrets: secrets as SipuniSecrets,
      phoneNumber,
    })
  }

  return originateAsteriskCall({
    accountId: account.id,
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    contactId: input.contactId,
    phoneNumber,
    credentials,
    secrets: secrets as AsteriskAriSecrets,
  })
}

export async function verifySipWebhookSecret(input: {
  workspaceId?: string
  accountId: string
  providedSecret: string | null
}): Promise<{ valid: true; account: SipChannelAccountRecord } | { valid: false }> {
  if (!input.providedSecret) {
    return { valid: false }
  }

  const account = await prisma.channelAccount.findFirst({
    where: {
      id: input.accountId,
      provider: Provider.sip,
      // Soft-disconnect qilingan akkauntlar webhook qabul qilmaydi.
      status: { not: "disconnected" },
      ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    },
    select: {
      id: true,
      workspaceId: true,
      name: true,
      externalId: true,
      accessTokenEncrypted: true,
      status: true,
      credentials: true,
    },
  })
  if (!account) {
    return { valid: false }
  }

  const typedAccount = account as SipChannelAccountRecord
  const pbxType = resolvePbxType(typedAccount.credentials)
  const secrets = parseSecrets(typedAccount, pbxType)
  if (!secrets || !secretsEqual(input.providedSecret, secrets.webhookSecret)) {
    return { valid: false }
  }

  return { valid: true, account: typedAccount }
}

async function resolveWorkspaceDealId(
  workspaceId: string,
  dealId: string | undefined,
): Promise<string | null> {
  if (!dealId) return null
  const deal = await prisma.deal.findFirst({
    where: { id: dealId, workspaceId, deletedAt: null },
    select: { id: true },
  })
  if (!deal) {
    logger.warn({ workspaceId, dealId }, "[sip] webhook dealId ignored: not found in workspace")
    return null
  }
  return deal.id
}

function resolveWebhookDirection(payload: SipWebhookPayload): "in" | "out" {
  return payload.direction ?? (payload.type === "call.outbound" ? CALL_DIRECTION_OUT : CALL_DIRECTION_IN)
}

/** Chatdagi qo'ng'iroq xabari Utel'niki bilan bir xil matnda ko'rinadi. */
function describeWebhookCall(payload: SipWebhookPayload): { text: string; callType: string } {
  const { messageText, messageCallType } = describeUtelCallMessage(
    resolveWebhookDirection(payload) === CALL_DIRECTION_OUT ? CallDirection.outgoing : CallDirection.incoming,
    payload.type === "call.missed" ? CallStatus.missed : CallStatus.answered,
  )
  return { text: messageText, callType: messageCallType }
}

/** null = hali jiringlayapti yoki javobsiz; javob berilgan qo'ng'iroqda PBX davomiylikni aytmasa ham 0. */
function resolveTalkSeconds(payload: SipWebhookPayload): number | null {
  if (payload.type === "call.missed") return null
  const answered = payload.type === "call.answered" || payload.type === "call.completed"
  return payload.durationSeconds || (answered ? 0 : null)
}

/** PBX mijoz raqamini davlat kodisiz yuborishi mumkin; kod faqat to'liq raqamga qo'shiladi, ichki 101 o'zgarmaydi. */
async function resolveCustomerNumber(account: SipChannelAccountRecord, rawPhone: string): Promise<string> {
  const country = resolveAccountCountry(account.credentials) ?? (await getWorkspacePhoneCountry(account.workspaceId))
  const national = rawPhone.replace(/\D/g, "").replace(/^0+/, "")
  const isNational = !rawPhone.trim().startsWith("+") && national.length === NATIONAL_NUMBER_LENGTHS[country]
  return normalizePhone(rawPhone, isNational ? country : null) ?? rawPhone
}

export async function processSipWebhookEvent(input: {
  account: SipChannelAccountRecord
  payload: SipWebhookPayload
}) {
  // Mijoz javob bermagan chiquvchi qo'ng'iroq "o'tkazib yuborilgan" emas.
  if (input.payload.type === "call.missed" && input.payload.direction === CALL_DIRECTION_OUT) {
    input = { ...input, payload: { ...input.payload, type: "call.outbound" } }
  }
  const phoneNumber = await resolveCustomerNumber(input.account, input.payload.phoneNumber)
  const direction = resolveWebhookDirection(input.payload)
  const occurredAt = new Date(input.payload.occurredAt ?? Date.now())
  const talkSeconds = resolveTalkSeconds(input.payload)
  // Payload'dagi dealId faqat shu workspace'ga tegishli bo'lsa bog'lanadi (cross-tenant linkni oldini olish).
  const dealId = await resolveWorkspaceDealId(input.account.workspaceId, input.payload.dealId)
  const chatKey = {
    workspaceId_channelAccountId_externalChatId: {
      workspaceId: input.account.workspaceId,
      channelAccountId: input.account.id,
      externalChatId: phoneNumber,
    },
  }
  const existingChat = await prisma.conversation.findUnique({
    where: chatKey,
    select: { contact: { select: { id: true, deletedAt: true } } },
  })
  const contactId = await resolveOrCreateContact({
    workspaceId: input.account.workspaceId,
    provider: Provider.sip,
    customerNumber: phoneNumber,
    ownerUserId: null,
    historical: false,
    lookupOnly: !isValidPhoneInput(phoneNumber),
    linkedContact: existingChat?.contact,
  })

  const conversation = await prisma.conversation.upsert({
    where: chatKey,
    update: {
      lastMessageAt: occurredAt,
      ...(dealId ? { dealId } : {}),
      ...(contactId ? { contactId } : {}),
      ...(direction === CALL_DIRECTION_IN ? { archivedAt: null, deletedAt: null } : {}),
    },
    create: {
      workspaceId: input.account.workspaceId,
      channelAccountId: input.account.id,
      externalChatId: phoneNumber,
      contactId,
      dealId: dealId ?? undefined,
      lastMessageAt: occurredAt,
    },
    select: { id: true, dealId: true },
  })

  // Bitta qo'ng'iroqning barcha eventlari bitta xabarga yoziladi; boshlanish eventi parallel takrorlanishi mumkin.
  const { count: insertedCount } = await prisma.message.createMany({
    data: [
      {
        workspaceId: input.account.workspaceId,
        conversationId: conversation.id,
        direction,
        externalMessageId: input.payload.externalCallId,
        status: CALL_MESSAGE_STATUS,
        ...describeWebhookCall(input.payload),
        callDurationSeconds: talkSeconds,
      },
    ],
    skipDuplicates: true,
  })
  const isNewCall = insertedCount === 1
  const message = await prisma.message.findUniqueOrThrow({
    where: {
      workspaceId_conversationId_externalMessageId: {
        workspaceId: input.account.workspaceId,
        conversationId: conversation.id,
        externalMessageId: input.payload.externalCallId,
      },
    },
    select: {
      id: true,
      text: true,
      direction: true,
      callType: true,
      callDurationSeconds: true,
      mediaUrl: true,
      createdAt: true,
    },
  })

  const isStartEvent = input.payload.type === "call.inbound" || input.payload.type === "call.outbound"
  const isRinging = message.callType === "incoming" && message.callDurationSeconds === null
  if (isNewCall) {
    if (input.payload.type === "call.missed" || input.payload.type === "call.inbound") {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { unreadCount: { increment: 1 } },
      })
    }
    await broadcastRealtime(input.account.workspaceId, {
      type: "message.received",
      payload: {
        conversationId: conversation.id,
        messageId: message.id,
        message: {
          id: message.id,
          text: message.text,
          direction,
          callType: message.callType,
          callDurationSeconds: message.callDurationSeconds,
          createdAt: message.createdAt.toISOString(),
        },
        sourceTs: occurredAt.getTime(),
      },
    })
  } else {
    // Natija faqat oldinga o'zgaradi: tugash eventi "missed"ni, guruhdagi boshqa raqamning "missed"i esa javobni o'chirmasin.
    const keepsOutcome =
      isStartEvent ||
      (input.payload.type === "call.completed" && message.callType === "missed") ||
      (input.payload.type === "call.missed" && !isRinging)
    // PBX yo'nalishni yubormasa, qo'ng'iroqning birinchi eventidagi yo'nalish saqlanadi.
    const finalPayload = { ...input.payload, direction: input.payload.direction ?? message.direction }
    // Davomiyligi aytilmagan keyingi event avval kelgan davomiylikni o'chirmaydi.
    const callDurationSeconds =
      message.callType === "missed" && keepsOutcome ? null : talkSeconds || (message.callDurationSeconds ?? talkSeconds)
    const data = {
      ...(keepsOutcome ? {} : { ...describeWebhookCall(finalPayload), direction: finalPayload.direction }),
      ...(callDurationSeconds === message.callDurationSeconds ? {} : { callDurationSeconds }),
    }
    if (Object.keys(data).length > 0) {
      await prisma.message.update({ where: { id: message.id }, data })
      await broadcastConversationUpdated(input.account.workspaceId, conversation.id, { lastMessageId: message.id })
    }
  }

  if (input.payload.recordingUrl && !message.mediaUrl) {
    // Navbat ishlamasa ham qo'ng'iroqning o'zi saqlangan: webhook xato qaytarmaydi.
    await enqueueSipRecording({
      workspaceId: input.account.workspaceId,
      conversationId: conversation.id,
      messageId: message.id,
      recordingUrl: input.payload.recordingUrl,
    }).catch((error) => {
      logger.error({ err: error, messageId: message.id }, "[sip] failed to queue call recording")
    })
  }

  const result = { conversationId: conversation.id, messageId: message.id }
  const eventsFor = (type: SipWebhookPayload["type"]) => {
    const target = {
      workspaceId: input.account.workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversation.id,
    }
    const details = {
      accountId: input.account.id,
      messageId: message.id,
      externalCallId: input.payload.externalCallId,
      phoneNumber,
      durationSeconds: input.payload.durationSeconds ?? null,
      recordingUrl: input.payload.recordingUrl ?? null,
    }
    return {
      timeline: { ...target, type, payload: { provider: Provider.sip, ...details } },
      event: {
        ...target,
        name: type,
        payload: { conversationId: conversation.id, dealId: conversation.dealId, ...details, channel: Provider.sip },
      },
    }
  }

  // Sipuni navbati javob bermagan har bir operator uchun "missed" yuboradi, keyin qo'ng'iroqni keyingisiga beradi.
  // Shuning uchun xabar kechiktiriladi; keyingi bosqich (yangi jiringlash yoki "missed") uni yangidan boshlaydi.
  const isMissed = message.callType === "missed" || (input.payload.type === "call.missed" && isRinging)
  if (
    resolvePbxType(input.account.credentials) === "sipuni" &&
    isMissed &&
    (isStartEvent || input.payload.type === "call.missed")
  ) {
    const scheduled = await scheduleSipMissedCall(
      { workspaceId: input.account.workspaceId, messageId: message.id, ...eventsFor("call.missed") },
      isStartEvent ? NEXT_OPERATOR_RING_MS : MISSED_CALL_DELAY_MS,
    ).then(
      () => true,
      (error) => {
        logger.error({ err: error, messageId: message.id }, "[sip] missed call not queued; reporting it now")
        return false
      },
    )
    if (scheduled) return result
  }

  const isRepeated =
    !isNewCall && (isStartEvent || (input.payload.type === "call.missed" && !isRinging))
  if (isRepeated) return result

  const { timeline, event } = eventsFor(input.payload.type)
  await recordTimelineEvent(timeline)
  if (isStartEvent || input.payload.type === "call.missed") {
    await emitEvent(event)
  }

  return result
}

export function normalizeSipuniWebhookEvent(raw: SipuniWebhookInput, accountId: string) {
  return normalizeSipuniWebhook(raw, accountId)
}
