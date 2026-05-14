import { decryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { normalizePhone } from "@/lib/server/contacts"
import { Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"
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

function detectSipTrunkCountry(phoneNumber: string | null | undefined): SipTrunkCountry | null {
  const compact = (phoneNumber ?? "").replace(/\D/g, "")
  if (compact.startsWith("998")) return "UZ"
  if (compact.startsWith("90")) return "TR"
  return null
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
  const explicitPhone = normalizePhone(input.explicitPhone ?? null)
  if (explicitPhone) {
    return explicitPhone
  }

  if (input.contactId) {
    const contact = await prisma.contact.findFirst({
      where: { id: input.contactId, workspaceId: input.workspaceId, deletedAt: null },
      select: { phone: true },
    })

    return normalizePhone(contact?.phone ?? null)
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

  return normalizePhone(deal?.contact?.phone ?? null)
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
  url.searchParams.set("variables", JSON.stringify(ariVariables))

  const authHeader = Buffer.from(`${input.secrets.ariUsername}:${input.secrets.ariPassword}`).toString("base64")
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${authHeader}`,
        Accept: "application/json",
      },
    })

    if (!response.ok) {
      const body = await response.text().catch(() => "")
      return {
        success: false,
        accountId: input.accountId,
        reason: "pbx_request_failed",
        detail: `${response.status} ${response.statusText} ${body}`.trim(),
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
    return {
      success: false,
      accountId: input.accountId,
      reason: "pbx_request_failed",
      detail: error instanceof Error ? error.message : "Unknown PBX error",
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
  const phoneNumber = await resolveCallTargetPhone({
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    contactId: input.contactId,
    explicitPhone: input.phone,
  })
  if (!phoneNumber) {
    return { success: false, accountId: null, reason: "phone_not_found" }
  }

  const targetCountry = detectSipTrunkCountry(phoneNumber)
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
  if (!secrets || secrets.webhookSecret !== input.providedSecret) {
    return { valid: false }
  }

  return { valid: true, account: typedAccount }
}

function mapWebhookCallType(type: SipWebhookPayload["type"]): string {
  if (type === "call.missed") return "missed"
  if (type === "call.inbound" || type === "call.answered" || type === "call.completed") return "incoming"
  return "outgoing"
}

function mapWebhookDirection(type: SipWebhookPayload["type"]): "in" | "out" {
  return type === "call.inbound" || type === "call.missed" ? CALL_DIRECTION_IN : CALL_DIRECTION_OUT
}

export async function processSipWebhookEvent(input: {
  account: SipChannelAccountRecord
  payload: SipWebhookPayload
}) {
  const phoneNumber = normalizePhone(input.payload.phoneNumber) ?? input.payload.phoneNumber
  const existingContact = await prisma.contact.findFirst({
    where: {
      workspaceId: input.account.workspaceId,
      OR: [
        { phone: phoneNumber },
        {
          identities: {
            some: {
              provider: Provider.sip,
              phone: phoneNumber,
            },
          },
        },
      ],
    },
    select: { id: true },
  })

  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_channelAccountId_externalChatId: {
        workspaceId: input.account.workspaceId,
        channelAccountId: input.account.id,
        externalChatId: phoneNumber,
      },
    },
    update: {
      lastMessageAt: new Date(input.payload.occurredAt ?? Date.now()),
      ...(input.payload.dealId ? { dealId: input.payload.dealId } : {}),
      ...(existingContact?.id ? { contactId: existingContact.id } : {}),
    },
    create: {
      workspaceId: input.account.workspaceId,
      channelAccountId: input.account.id,
      externalChatId: phoneNumber,
      contactId: existingContact?.id,
      dealId: input.payload.dealId,
      lastMessageAt: new Date(input.payload.occurredAt ?? Date.now()),
      unreadCount: input.payload.type === "call.missed" || input.payload.type === "call.inbound" ? 1 : 0,
    },
    select: { id: true, dealId: true },
  })

  const message = await prisma.message.upsert({
    where: {
      workspaceId_conversationId_externalMessageId: {
        workspaceId: input.account.workspaceId,
        conversationId: conversation.id,
        externalMessageId: input.payload.eventId,
      },
    },
    update: {
      callDurationSeconds: input.payload.durationSeconds ?? null,
    },
    create: {
      workspaceId: input.account.workspaceId,
      conversationId: conversation.id,
      direction: mapWebhookDirection(input.payload.type),
      externalMessageId: input.payload.eventId,
      text: input.payload.type,
      status: CALL_MESSAGE_STATUS,
      callType: mapWebhookCallType(input.payload.type),
      callDurationSeconds: input.payload.durationSeconds ?? null,
    },
    select: { id: true },
  })

  await recordTimelineEvent({
    workspaceId: input.account.workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: input.payload.type,
    payload: {
      provider: Provider.sip,
      accountId: input.account.id,
      messageId: message.id,
      externalCallId: input.payload.externalCallId,
      phoneNumber,
      durationSeconds: input.payload.durationSeconds ?? null,
      recordingUrl: input.payload.recordingUrl ?? null,
    },
  })

  if (input.payload.type === "call.inbound" || input.payload.type === "call.outbound" || input.payload.type === "call.missed") {
    await emitEvent({
      name: input.payload.type,
      workspaceId: input.account.workspaceId,
      entityType: TimelineEntityType.conversation,
      entityId: conversation.id,
      payload: {
        conversationId: conversation.id,
        dealId: conversation.dealId,
        accountId: input.account.id,
        messageId: message.id,
        externalCallId: input.payload.externalCallId,
        phoneNumber,
        durationSeconds: input.payload.durationSeconds ?? null,
        recordingUrl: input.payload.recordingUrl ?? null,
        channel: Provider.sip,
      },
    })
  }

  return {
    conversationId: conversation.id,
    messageId: message.id,
  }
}

export function normalizeSipuniWebhookEvent(raw: SipuniWebhookInput, accountId: string) {
  return normalizeSipuniWebhook(raw, accountId)
}
