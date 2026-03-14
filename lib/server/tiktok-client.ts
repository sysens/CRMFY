import { prisma } from "./db"
import { Provider, Direction, MessageStatus, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
import { broadcastRealtime } from "./realtime"
import { logger } from "./logger"
import { decryptSecret } from "./crypto"
import { uploadRemoteMediaToR2 } from "./media-storage"

const TIKTOK_BUSINESS_API = "https://business-api.tiktok.com/open_api/v1.3"

interface TikTokTokenResponse {
  access_token: string
  open_id: string
  refresh_token: string
  expires_in: number
  refresh_expires_in: number
  scope: string
  token_type: string
  error?: string
  error_description?: string
}

export async function exchangeTikTokCodeForToken(
  code: string,
  clientKey: string,
  clientSecret: string,
  redirectUri: string,
  codeVerifier: string
): Promise<TikTokTokenResponse> {
  const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  })

  const data = await response.json()

  if (!response.ok || data.error) {
    throw new Error(data.error_description || data.message || "TikTok token olishda xatolik")
  }

  return data
}

// PKCE helper functions
function generateCodeVerifier(): string {
  const array = new Uint8Array(32)
  crypto.getRandomValues(array)
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(verifier)
  const digest = await crypto.subtle.digest("SHA-256", data)
  const base64 = btoa(String.fromCharCode(...new Uint8Array(digest)))
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export async function buildTikTokOAuthUrl(
  clientKey: string,
  redirectUri: string,
  state: string
): Promise<{ url: string; codeVerifier: string }> {
  // TikTok Login Kit scope
  const scopes = "user.info.basic"

  const codeVerifier = generateCodeVerifier()
  const codeChallenge = await generateCodeChallenge(codeVerifier)

  const url = new URL("https://www.tiktok.com/v2/auth/authorize/")
  url.searchParams.set("client_key", clientKey)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("scope", scopes)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)
  url.searchParams.set("code_challenge", codeChallenge)
  url.searchParams.set("code_challenge_method", "S256")

  return { url: url.toString(), codeVerifier }
}

export async function getTikTokUserInfo(accessToken: string) {
  const response = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name", {
    headers: {
      "Authorization": `Bearer ${accessToken}`,
    },
  })

  const data = await response.json()
  logger.info({ data }, "[TikTok user info response]")

  if (!response.ok) {
    throw new Error(data.error?.message || `TikTok user info olishda xatolik: ${response.status}`)
  }

  // TikTok v2 API javob formati: { data: { user: {...} }, error: {...} }
  if (data.error && data.error.code !== "ok") {
    throw new Error(data.error.message || "TikTok API xatoligi")
  }

  // User ma'lumotlari yo'q bo'lsa default qaytarish
  const user = data.data?.user || {}
  return {
    open_id: user.open_id || "",
    display_name: user.display_name || "TikTok User",
    avatar_url: user.avatar_url || "",
    union_id: user.union_id || "",
  }
}

export async function getTikTokBusinessUserInfo(accessToken: string) {
  const response = await fetch(`${TIKTOK_BUSINESS_API}/business/account/info/`, {
    headers: {
      "Access-Token": accessToken,
    },
  })

  const data = await response.json()

  if (!response.ok || data.code !== 0) {
    throw new Error(data.message || "TikTok API xatoligi")
  }

  return data.data
}

export async function sendTikTokMessage(
  accessToken: string,
  openId: string,
  recipientOpenId: string,
  text: string
) {
  const response = await fetch(`${TIKTOK_BUSINESS_API}/business/message/send/`, {
    method: "POST",
    headers: {
      "Access-Token": accessToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      recipient_open_id: recipientOpenId,
      message_content: {
        text,
      },
    }),
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.message || "TikTok xabar yuborishda xatolik")
  }

  const data = await response.json()
  if (data.code !== 0) {
    throw new Error(data.message || "TikTok API xatoligi")
  }

  return data.data
}

interface TikTokWebhookEvent {
  event_type?: string
  event?: string
  data?: {
    sender_open_id?: string
    recipient_open_id?: string
    user_openid?: string
    open_id?: string
    message_content?: {
      text?: string
      type?: string
      url?: string
      media_url?: string
      image_url?: string
      video_url?: string
      audio_url?: string
      file_url?: string
      mime_type?: string
    }
    content?: string
    message_id?: string
    create_time?: number
  }
  sender_open_id?: string
  recipient_open_id?: string
  user_openid?: string
  open_id?: string
  message_content?: {
    text?: string
    type?: string
    url?: string
    media_url?: string
    image_url?: string
    video_url?: string
    audio_url?: string
    file_url?: string
    mime_type?: string
  }
  content?: string
  message_id?: string
  create_time?: number
}

function extractTikTokMessageText(content: string | undefined): string | undefined {
  if (!content) return undefined

  try {
    const parsed = JSON.parse(content) as { text?: unknown }
    if (typeof parsed.text === "string" && parsed.text.trim().length > 0) {
      return parsed.text.trim()
    }
  } catch {
    // not JSON, fallback to raw content
  }

  const trimmed = content.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function parseTikTokTimestamp(value: unknown): Date {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return new Date()
  if (numeric > 10_000_000_000) {
    return new Date(Math.floor(numeric))
  }
  return new Date(Math.floor(numeric) * 1000)
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null
}

function extractHttpUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined
    return trimmed
  } catch {
    return undefined
  }
}

function inferTikTokMimeType(type: string | undefined): string | undefined {
  if (!type) return undefined
  const normalized = type.toLowerCase()
  if (normalized === "image") return "image/jpeg"
  if (normalized === "video") return "video/mp4"
  if (normalized === "audio") return "audio/ogg"
  if (normalized === "file") return "application/octet-stream"
  if (normalized.includes("/")) return normalized
  return undefined
}

function placeholderFromTikTokType(type: string | undefined): string {
  const normalized = (type || "").toLowerCase()
  if (normalized.startsWith("image/")) return "[Image]"
  if (normalized.startsWith("video/")) return "[Video]"
  if (normalized.startsWith("audio/")) return "[Audio]"
  if (normalized === "image") return "[Image]"
  if (normalized === "video") return "[Video]"
  if (normalized === "audio") return "[Audio]"
  if (normalized === "file") return "[File]"
  return "[Media]"
}

function pickMediaUrlFromObject(source: Record<string, unknown> | null): { url?: string; type?: string } {
  if (!source) return {}

  const directKeys = ["media_url", "url", "image_url", "video_url", "audio_url", "file_url"]
  for (const key of directKeys) {
    const candidateUrl = extractHttpUrl(source[key])
    if (candidateUrl) {
      const candidateType = typeof source.type === "string" ? source.type : undefined
      return { url: candidateUrl, type: candidateType }
    }
  }

  const mediaObj = asObject(source.media)
  if (mediaObj) {
    const nested = pickMediaUrlFromObject(mediaObj)
    if (nested.url) return nested
  }

  const attachmentObj = asObject(source.attachment)
  if (attachmentObj) {
    const nested = pickMediaUrlFromObject(attachmentObj)
    if (nested.url) return nested
  }

  const messageContentObj = asObject(source.message_content)
  if (messageContentObj) {
    const nested = pickMediaUrlFromObject(messageContentObj)
    if (nested.url) {
      const nestedType =
        nested.type ||
        (typeof messageContentObj.type === "string" ? messageContentObj.type : undefined)
      return { url: nested.url, type: nestedType }
    }
  }

  if (typeof source.content === "string") {
    try {
      const parsed = JSON.parse(source.content)
      const parsedObj = asObject(parsed)
      if (parsedObj) {
        const nested = pickMediaUrlFromObject(parsedObj)
        if (nested.url) return nested
      }
    } catch {
      // ignore non-json content
    }
  }

  return {}
}

async function getTikTokAccessToken(channelAccountId: string): Promise<string | null> {
  const account = await prisma.channelAccount.findUnique({
    where: { id: channelAccountId },
    select: { accessTokenEncrypted: true },
  })
  if (!account?.accessTokenEncrypted) return null

  try {
    return decryptSecret(account.accessTokenEncrypted)
  } catch {
    return account.accessTokenEncrypted
  }
}

export async function processTikTokWebhook(
  workspaceId: string,
  channelAccountId: string,
  event: TikTokWebhookEvent,
  ownOpenId?: string
): Promise<void> {
  // TikTok webhook formati variantlarga ega bo'lishi mumkin
  const eventType = (event.event_type || event.event || "").toLowerCase()

  const rawData = (event.data && typeof event.data === "object" ? event.data : event) as Record<string, unknown>
  const nestedMessage =
    rawData.message && typeof rawData.message === "object"
      ? (rawData.message as Record<string, unknown>)
      : null

  const recipientOpenId =
    (rawData.recipient_open_id as string | undefined) ||
    (nestedMessage?.recipient_open_id as string | undefined)
  const senderId =
    (rawData.sender_open_id as string | undefined) ||
    (rawData.user_openid as string | undefined) ||
    (rawData.open_id as string | undefined) ||
    (nestedMessage?.sender_open_id as string | undefined) ||
    (nestedMessage?.user_openid as string | undefined) ||
    (nestedMessage?.open_id as string | undefined)
  const textFromContent = extractTikTokMessageText(
    (rawData.content as string | undefined) ||
      (nestedMessage?.content as string | undefined)
  )
  const mediaFromRaw = pickMediaUrlFromObject(rawData)
  const mediaFromNested = pickMediaUrlFromObject(nestedMessage)
  const mediaUrlCandidate = mediaFromRaw.url || mediaFromNested.url
  const mediaTypeCandidate = mediaFromRaw.type || mediaFromNested.type
  const messageContent =
    (rawData.message_content as { text?: string } | undefined) ||
    (nestedMessage?.message_content as { text?: string } | undefined)
  const text =
    messageContent?.text?.trim() ||
    (typeof rawData.text === "string" ? rawData.text.trim() : undefined) ||
    (typeof nestedMessage?.text === "string" ? nestedMessage.text.trim() : undefined) ||
    textFromContent ||
    (mediaUrlCandidate ? placeholderFromTikTokType(mediaTypeCandidate) : undefined)
  const normalizedText = text ?? ""
  const messageId =
    (rawData.message_id as string | undefined) ||
    (nestedMessage?.message_id as string | undefined) ||
    (typeof rawData.create_time === "number" ? rawData.create_time.toString() : undefined) ||
    (typeof nestedMessage?.create_time === "number" ? nestedMessage.create_time.toString() : undefined)
  const messageAt = parseTikTokTimestamp(
    rawData.create_time ?? nestedMessage?.create_time ?? Date.now()
  )

  const hasMessageShape = Boolean(senderId && text)
  if (eventType && !eventType.includes("message") && !hasMessageShape) {
    return
  }

  if (!senderId || (!normalizedText && !mediaUrlCandidate)) {
    logger.warn({ senderId, text: normalizedText, mediaUrlCandidate }, "[tiktok webhook] Missing senderId and payload")
    return
  }

  const isOutgoingFromOwn = Boolean(ownOpenId && senderId === ownOpenId)
  if (ownOpenId && !isOutgoingFromOwn && recipientOpenId && recipientOpenId !== ownOpenId) {
    logger.debug(
      { recipientOpenId, ownOpenId },
      "[tiktok webhook] ignoring message for another recipient"
    )
    return
  }

  const peerOpenId = isOutgoingFromOwn ? recipientOpenId : senderId
  if (!peerOpenId) {
    logger.warn(
      { senderId, recipientOpenId, ownOpenId },
      "[tiktok webhook] Missing peer open id for conversation mapping"
    )
    return
  }

  const direction = isOutgoingFromOwn ? Direction.out : Direction.in
  let mediaUrl: string | null = null
  let mediaType: string | null = null

  if (mediaUrlCandidate) {
    const accessToken = await getTikTokAccessToken(channelAccountId)
    const uploaded = await uploadRemoteMediaToR2({
      workspaceId,
      provider: "tiktok",
      remoteUrl: mediaUrlCandidate,
      mediaTypeHint: inferTikTokMimeType(mediaTypeCandidate),
      sourceId: messageId || `${peerOpenId}-${messageAt.getTime()}`,
      folder: "inbound",
      requestInit: accessToken
        ? {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          }
        : undefined,
    })

    if (uploaded) {
      mediaUrl = uploaded.url
      mediaType = uploaded.mediaType
    } else {
      mediaType = inferTikTokMimeType(mediaTypeCandidate) ?? mediaTypeCandidate ?? null
    }
  }

  if (messageId) {
    const duplicate = await prisma.message.findFirst({
      where: {
        workspaceId,
        externalMessageId: messageId,
      },
      select: {
        id: true,
      },
    })
    if (duplicate) {
      logger.debug({ messageId }, "[tiktok webhook] duplicate message ignored")
      return
    }
  }

  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.tiktok,
        externalId: peerOpenId,
      },
    },
  })

  let contactId = existingIdentity?.contactId
  if (!contactId) {
    const leadSource = await ensureLeadSource(workspaceId, "tiktok", "TikTok")
    const contact = await prisma.contact.create({
      data: {
        workspaceId,
        name: `TikTok User ${peerOpenId.slice(-6)}`,
        leadSourceId: leadSource.id,
      },
    })
    contactId = contact.id
    await prisma.contactIdentity.create({
      data: {
        workspaceId,
        contactId,
        provider: Provider.tiktok,
        externalId: peerOpenId,
      },
    })
  }

  const unreadIncrement = direction === Direction.in ? 1 : 0

  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_channelAccountId_externalChatId: {
        workspaceId,
        channelAccountId,
        externalChatId: peerOpenId,
      },
    },
    update: {
      lastMessageAt: messageAt,
      ...(unreadIncrement > 0 ? { unreadCount: { increment: unreadIncrement } } : {}),
      contactId,
      channelAccountId,
    },
    create: {
      workspaceId,
      channelAccountId,
      externalChatId: peerOpenId,
      contactId,
      lastMessageAt: messageAt,
      unreadCount: unreadIncrement,
    },
  })

  const savedMessage = await prisma.message.create({
    data: {
      workspaceId,
      conversationId: conversation.id,
      direction,
      externalMessageId: messageId,
      text: normalizedText,
      mediaUrl: mediaUrl ?? undefined,
      mediaType: mediaType ?? undefined,
      status: MessageStatus.sent,
      createdAt: messageAt,
    },
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: direction === Direction.in ? "message.received.tiktok" : "conversation.message_sent",
    payload:
      direction === Direction.in
        ? { messageId: savedMessage.id, text: normalizedText }
        : {
            provider: "tiktok",
            messageId: savedMessage.id,
            externalMessageId: savedMessage.externalMessageId,
            text: normalizedText,
            mediaUrl: savedMessage.mediaUrl,
            mediaType: savedMessage.mediaType,
          },
  })

  await emitEvent({
    name: direction === Direction.in ? "message.received" : "message.sent",
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      channel: Provider.tiktok,
      ...(direction === Direction.out ? { status: "sent" } : {}),
    },
  })

  broadcastRealtime(workspaceId, {
    type: direction === Direction.in ? "message.received" : "message.sent",
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      ...(direction === Direction.out ? { status: "sent" } : {}),
      message: {
        id: savedMessage.id,
        text: savedMessage.text,
        mediaType: savedMessage.mediaType,
        mediaUrl: savedMessage.mediaUrl,
        hasMedia: Boolean(savedMessage.mediaUrl),
        direction: savedMessage.direction,
        createdAt: savedMessage.createdAt,
      },
    },
  })
}
