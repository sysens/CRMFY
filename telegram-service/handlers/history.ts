import { Api } from "telegram"
import type { Redis } from "ioredis"

import { logger } from "../utils/logger"
import { safeRedisPublish, telegramChannels } from "../utils/redis"
import { activeClients } from "../state"
import { SyncHistoryData } from "../utils/types"
import {
  extractMediaInfo,
  extractSenderId,
  getMessageText,
  normalizeChatId,
  TELEGRAM_SERVICE_USER_ID,
} from "../utils/utils"
import { connectClient, resolveInputPeer } from "../utils/client-connection"
import { formatTelegramEntitiesToMarkdown } from "../utils/format-entities"

interface PersonalDialogSnapshot {
  id: string
  unreadCount: number
}

async function ensureClientConnected(channelAccountId: string) {
  const client = activeClients.get(channelAccountId)
  if (!client) {
    throw new Error(`Client not found: ${channelAccountId}`)
  }

  if (!client.connected) {
    logger.warn(`Client ${channelAccountId} not connected for history sync, attempting reconnect...`)
    try {
      await connectClient(client)
    } catch (error) {
      throw new Error(`Failed to connect client: ${error instanceof Error ? error.message : "Unknown error"}`)
    }
  }

  return client
}

async function publishHistoryMessage(
  publisher: Redis | null,
  payload: {
    channelAccountId: string
    workspaceId: string
    chatId: string
    message: Api.Message
  }
) {
  const senderId = extractSenderId(payload.message)
  const mediaInfo = extractMediaInfo(payload.message)
  const groupedId = payload.message.groupedId?.toString()
  const chatIdStr = payload.message.chatId?.toString()
  const isOutgoing = Boolean(payload.message.out)

  if (isOutgoing && chatIdStr) {
    try {
      const peerEntity = await activeClients.get(payload.channelAccountId)?.getEntity(chatIdStr)
      if (peerEntity && "firstName" in peerEntity && (peerEntity as Api.User).bot) {
        return
      }
    } catch {
      // ignore and continue
    }
  }

  let firstName: string | undefined
  let lastName: string | undefined
  let username: string | undefined
  let phone: string | undefined

  const client = activeClients.get(payload.channelAccountId)
  const peerId = isOutgoing ? (chatIdStr ?? payload.chatId) : (senderId ?? chatIdStr ?? payload.chatId)

  if (peerId && client) {
    try {
      const userEntity = await client.getEntity(peerId)
      if (userEntity && "firstName" in userEntity) {
        const user = userEntity as Api.User
        if (user.bot) return
        firstName = user.firstName
        lastName = user.lastName || undefined
        username = user.username || undefined
        phone = user.phone || undefined
      }
    } catch {
      if (chatIdStr) {
        try {
          const peerEntity = await client.getEntity(chatIdStr)
          if (peerEntity && "firstName" in peerEntity && !(peerEntity as Api.User).bot) {
            firstName = (peerEntity as Api.User).firstName
            lastName = (peerEntity as Api.User).lastName || undefined
            username = (peerEntity as Api.User).username || undefined
            phone = (peerEntity as Api.User).phone || undefined
          }
        } catch {
          // ignore
        }
      }
    }
  }

  const rawText = getMessageText(payload.message)
  const text = formatTelegramEntitiesToMarkdown(rawText, payload.message.entities) || rawText

  await safeRedisPublish(
    publisher,
    telegramChannels.message,
    JSON.stringify({
      channelAccountId: payload.channelAccountId,
      workspaceId: payload.workspaceId,
      chatId: payload.chatId,
      messageId: payload.message.id,
      text,
      fromId: senderId,
      firstName,
      lastName,
      username,
      phone,
      media: Boolean(payload.message.media),
      mediaInfo,
      groupedId,
      timestamp: payload.message.date * 1000,
      isHistory: true,
      isOutgoing,
    })
  )
}

async function syncSingleChatHistory(
  publisher: Redis | null,
  params: {
    channelAccountId: string
    workspaceId: string
    chatId: string
    limit: number
  }
): Promise<number> {
  const client = await ensureClientConnected(params.channelAccountId)
  const peer = await resolveInputPeer(client, normalizeChatId(params.chatId))
  const messages = await client.getMessages(peer, { limit: params.limit })

  const batchSize = 10
  for (let i = 0; i < messages.length; i += batchSize) {
    const batch = messages.slice(i, i + batchSize)

    for (const message of batch) {
      if (!(message instanceof Api.Message)) {
        continue
      }

      if (!message.message && !message.media) {
        continue
      }

      await publishHistoryMessage(publisher, {
        channelAccountId: params.channelAccountId,
        workspaceId: params.workspaceId,
        chatId: params.chatId,
        message,
      })
    }

    if (i + batchSize < messages.length) {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }

  return messages.length
}

async function resolvePersonalDialogSnapshots(channelAccountId: string): Promise<PersonalDialogSnapshot[]> {
  const client = await ensureClientConnected(channelAccountId)
  const snapshots: PersonalDialogSnapshot[] = []

  for await (const dialog of client.iterDialogs({ limit: 100 })) {
    if (!dialog.entity || dialog.entity.className !== "User") {
      continue
    }

    const user = dialog.entity as Api.User
    if (user.bot) {
      continue
    }

    const dialogId = dialog.id?.toString()
    if (dialogId && dialogId !== TELEGRAM_SERVICE_USER_ID) {
      snapshots.push({
        id: dialogId,
        unreadCount: Math.max(0, Math.trunc(dialog.unreadCount ?? 0)),
      })
    }
  }

  return snapshots
}

async function publishUnreadSnapshot(
  publisher: Redis | null,
  payload: {
    channelAccountId: string
    workspaceId: string
    chatId: string
    unreadCount: number
  }
) {
  await safeRedisPublish(
    publisher,
    telegramChannels.message,
    JSON.stringify({
      type: "inbox_unread_snapshot",
      channelAccountId: payload.channelAccountId,
      workspaceId: payload.workspaceId,
      chatId: payload.chatId,
      unreadCount: payload.unreadCount,
      timestamp: Date.now(),
    })
  )
}

export async function handleSyncHistory(publisher: Redis | null, data: SyncHistoryData) {
  const { channelAccountId, workspaceId, chatId, limit = 100 } = data

  try {
    const dialogSnapshots = chatId
      ? [{ id: String(chatId), unreadCount: 0 }]
      : await resolvePersonalDialogSnapshots(channelAccountId)
    let totalMessages = 0

    for (const dialog of dialogSnapshots) {
      totalMessages += await syncSingleChatHistory(publisher, {
        channelAccountId,
        workspaceId,
        chatId: dialog.id,
        limit,
      })

      if (!chatId) {
        await publishUnreadSnapshot(publisher, {
          channelAccountId,
          workspaceId,
          chatId: dialog.id,
          unreadCount: dialog.unreadCount,
        })
      }
    }

    await safeRedisPublish(
      publisher,
      telegramChannels.syncComplete,
      JSON.stringify({
        channelAccountId,
        chatId: chatId ?? null,
        chats: dialogSnapshots.length,
        count: totalMessages,
        success: true,
      })
    )

    logger.info(`History synced: ${totalMessages} messages across ${dialogSnapshots.length} chats`)
  } catch (error) {
    logger.error("Failed to sync history:", error)

    await safeRedisPublish(
      publisher,
      telegramChannels.syncComplete,
      JSON.stringify({
        channelAccountId,
        chatId: chatId ?? null,
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      })
    )
  }
}
