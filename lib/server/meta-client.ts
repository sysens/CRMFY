import { prisma } from "./db"
import { Provider, Direction, MessageStatus, TimelineEntityType } from "@prisma/client"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
import { broadcastRealtime } from "./realtime"
import { logger } from "./logger"

const META_GRAPH_API = "https://graph.facebook.com/v21.0"

interface MetaTokenResponse {
  access_token: string
  token_type: string
  expires_in?: number
}

interface MetaLongLivedTokenResponse {
  access_token: string
  token_type: string
  expires_in: number
}

interface InstagramAccount {
  id: string
  username: string
  name?: string
  profile_picture_url?: string
}

interface FacebookPage {
  id: string
  name: string
  access_token: string
  instagram_business_account?: {
    id: string
    username: string
  }
}

interface MetaUserInfo {
  id: string
  name: string
}

export async function exchangeCodeForToken(
  code: string,
  redirectUri: string,
  clientId: string,
  clientSecret: string,
  provider: "instagram" | "facebook"
): Promise<MetaTokenResponse> {
  const tokenUrl = provider === "instagram"
    ? "https://api.instagram.com/oauth/access_token"
    : `${META_GRAPH_API}/oauth/access_token`

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    code,
  })

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error((error as any).error_message || (error as any).error?.message || "Token olishda xatolik")
  }

  return response.json()
}

export async function exchangeForLongLivedToken(
  shortLivedToken: string,
  clientSecret: string,
  provider: "instagram" | "facebook"
): Promise<MetaLongLivedTokenResponse> {
  const clientId = provider === "instagram" 
    ? process.env.INSTAGRAM_APP_ID 
    : process.env.FACEBOOK_APP_ID

  const url = new URL(`${META_GRAPH_API}/oauth/access_token`)
  url.searchParams.set("grant_type", "fb_exchange_token")
  url.searchParams.set("client_id", clientId || "")
  url.searchParams.set("client_secret", clientSecret)
  url.searchParams.set("fb_exchange_token", shortLivedToken)

  const response = await fetch(url.toString())

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error((error as any).error?.message || "Long-lived token olishda xatolik")
  }

  return response.json()
}

export async function getInstagramBusinessAccounts(
  accessToken: string
): Promise<{ pages: FacebookPage[]; instagramAccounts: InstagramAccount[] }> {
  const pagesUrl = new URL(`${META_GRAPH_API}/me/accounts`)
  pagesUrl.searchParams.set("fields", "id,name,access_token,instagram_business_account{id,username,name,profile_picture_url}")
  pagesUrl.searchParams.set("access_token", accessToken)

  const response = await fetch(pagesUrl.toString())
  
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error((error as any).error?.message || "Pages olishda xatolik")
  }

  const data = await response.json() as { data: FacebookPage[] }
  const pages = data.data || []
  
  const instagramAccounts: InstagramAccount[] = pages
    .filter(page => page.instagram_business_account)
    .map(page => ({
      id: page.instagram_business_account!.id,
      username: page.instagram_business_account!.username,
      pageId: page.id,
      pageName: page.name,
      pageAccessToken: page.access_token,
    })) as any

  return { pages, instagramAccounts }
}

export async function getFacebookPages(accessToken: string): Promise<FacebookPage[]> {
  const url = new URL(`${META_GRAPH_API}/me/accounts`)
  url.searchParams.set("fields", "id,name,access_token")
  url.searchParams.set("access_token", accessToken)

  const response = await fetch(url.toString())

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error((error as any).error?.message || "Pages olishda xatolik")
  }

  const data = await response.json() as { data: FacebookPage[] }
  return data.data || []
}

export async function getMetaUserInfo(accessToken: string): Promise<MetaUserInfo> {
  const url = new URL(`${META_GRAPH_API}/me`)
  url.searchParams.set("fields", "id,name")
  url.searchParams.set("access_token", accessToken)

  const response = await fetch(url.toString())

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error((error as any).error?.message || "User info olishda xatolik")
  }

  return response.json()
}

export async function sendInstagramMessage(
  igUserId: string,
  recipientId: string,
  text: string,
  accessToken: string
): Promise<{ message_id: string }> {
  const url = `${META_GRAPH_API}/${igUserId}/messages`

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text },
    }),
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error((error as any).error?.message || "Xabar yuborishda xatolik")
  }

  return response.json()
}

export async function sendFacebookMessage(
  pageId: string,
  recipientId: string,
  text: string,
  accessToken: string
): Promise<{ message_id: string }> {
  const url = `${META_GRAPH_API}/${pageId}/messages`

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text },
      messaging_type: "RESPONSE",
    }),
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error((error as any).error?.message || "Xabar yuborishda xatolik")
  }

  return response.json()
}

export function buildInstagramOAuthUrl(
  clientId: string,
  redirectUri: string,
  state: string
): string {
  const scopes = [
    "instagram_basic",
    "instagram_manage_messages",
    "pages_show_list",
    "pages_messaging",
    "pages_read_engagement",
  ].join(",")

  const url = new URL("https://www.facebook.com/v21.0/dialog/oauth")
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("scope", scopes)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)

  return url.toString()
}

export function buildFacebookOAuthUrl(
  clientId: string,
  redirectUri: string,
  state: string
): string {
  const scopes = [
    "pages_messaging",
    "pages_show_list",
    "pages_read_engagement",
    "pages_manage_metadata",
  ].join(",")

  const url = new URL("https://www.facebook.com/v21.0/dialog/oauth")
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("scope", scopes)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)

  return url.toString()
}

export async function processInstagramWebhook(
  workspaceId: string,
  channelAccountId: string,
  entry: any
): Promise<void> {
  const messaging = entry.messaging?.[0]
  if (!messaging) return

  const senderId = messaging.sender?.id
  const recipientId = messaging.recipient?.id
  const message = messaging.message

  if (!senderId || !message || senderId === recipientId) return

  const text = message.text || ""
  const messageId = message.mid

  if (!text.trim()) return

  logger.info({ workspaceId, senderId, messageId }, "[instagram] webhook message")

  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.instagram,
        externalId: senderId,
      },
    },
  })

  let contactId = existingIdentity?.contactId
  if (!contactId) {
    const leadSource = await ensureLeadSource(workspaceId, "instagram", "Instagram")
    const contact = await prisma.contact.create({
      data: {
        workspaceId,
        name: `Instagram User ${senderId.slice(-6)}`,
        leadSourceId: leadSource.id,
      },
    })
    contactId = contact.id
    await prisma.contactIdentity.create({
      data: {
        workspaceId,
        contactId,
        provider: Provider.instagram,
        externalId: senderId,
      },
    })
  }

  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_externalChatId: {
        workspaceId,
        externalChatId: senderId,
      },
    },
    update: {
      lastMessageAt: new Date(),
      unreadCount: { increment: 1 },
      contactId,
      channelAccountId,
    },
    create: {
      workspaceId,
      channelAccountId,
      externalChatId: senderId,
      contactId,
      lastMessageAt: new Date(),
      unreadCount: 1,
    },
  })

  const savedMessage = await prisma.message.create({
    data: {
      workspaceId,
      conversationId: conversation.id,
      direction: Direction.in,
      externalMessageId: messageId,
      text,
      status: MessageStatus.sent,
    },
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: "message.received.instagram",
    payload: { messageId: savedMessage.id, text },
  })

  await emitEvent({
    name: "message.received",
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      channel: Provider.instagram,
    },
  })

  broadcastRealtime(workspaceId, {
    type: "message.received",
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      message: {
        id: savedMessage.id,
        text: savedMessage.text,
        direction: savedMessage.direction,
        createdAt: savedMessage.createdAt,
      },
    },
  })
}

export async function processFacebookWebhook(
  workspaceId: string,
  channelAccountId: string,
  entry: any
): Promise<void> {
  const messaging = entry.messaging?.[0]
  if (!messaging) return

  const senderId = messaging.sender?.id
  const recipientId = messaging.recipient?.id
  const message = messaging.message

  if (!senderId || !message || senderId === recipientId) return

  const text = message.text || ""
  const messageId = message.mid

  if (!text.trim()) return

  logger.info({ workspaceId, senderId, messageId }, "[facebook] webhook message")

  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: Provider.facebook,
        externalId: senderId,
      },
    },
  })

  let contactId = existingIdentity?.contactId
  if (!contactId) {
    const leadSource = await ensureLeadSource(workspaceId, "facebook", "Facebook Messenger")
    const contact = await prisma.contact.create({
      data: {
        workspaceId,
        name: `Facebook User ${senderId.slice(-6)}`,
        leadSourceId: leadSource.id,
      },
    })
    contactId = contact.id
    await prisma.contactIdentity.create({
      data: {
        workspaceId,
        contactId,
        provider: Provider.facebook,
        externalId: senderId,
      },
    })
  }

  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_externalChatId: {
        workspaceId,
        externalChatId: senderId,
      },
    },
    update: {
      lastMessageAt: new Date(),
      unreadCount: { increment: 1 },
      contactId,
      channelAccountId,
    },
    create: {
      workspaceId,
      channelAccountId,
      externalChatId: senderId,
      contactId,
      lastMessageAt: new Date(),
      unreadCount: 1,
    },
  })

  const savedMessage = await prisma.message.create({
    data: {
      workspaceId,
      conversationId: conversation.id,
      direction: Direction.in,
      externalMessageId: messageId,
      text,
      status: MessageStatus.sent,
    },
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: "message.received.facebook",
    payload: { messageId: savedMessage.id, text },
  })

  await emitEvent({
    name: "message.received",
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      channel: Provider.facebook,
    },
  })

  broadcastRealtime(workspaceId, {
    type: "message.received",
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      message: {
        id: savedMessage.id,
        text: savedMessage.text,
        direction: savedMessage.direction,
        createdAt: savedMessage.createdAt,
      },
    },
  })
}
