import { randomUUID } from "node:crypto"

import type { ChannelAccount, Prisma } from "@prisma/client"

import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { startConversationSla, stopConversationSla } from "@/lib/server/inbox/conversation-sla"
import { resetConversationUnreadCountByConversationId } from "@/lib/server/inbox/read-state"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { logger } from "@/lib/server/logger"
import { broadcastRealtime, type RealtimeEvent } from "@/lib/server/realtime"
import { redis } from "@/lib/server/redis"
import {
  getZernioChannelConfig,
  readZernioCredentials,
} from "@/lib/server/zernio-inbox-config"
import { setZernioConversationStatus } from "@/lib/server/zernio-inbox-actions"
import {
  listInboxConversationMessages,
  listInboxConversations,
  ZernioInboxRateLimitError,
  type ZernioInboxConversation,
  type ZernioInboxPlatform,
} from "@/lib/server/zernio-inbox-client"
import { copyZernioMessageMedia } from "@/lib/server/zernio-inbox-media"
import {
  hasUsableZernioParticipantIdentity,
  ensureZernioContact,
  isOwnStorageUrl,
  isZernioPlaceholderName,
  splitZernioMessageAttachments,
  syncZernioMessage,
  upsertZernioConversation,
  zernioConversationWithSenderNameFallback,
  type SyncZernioMessageOutcome,
  type ZernioMessagePart,
  type ZernioSyncChannelAccount,
} from "@/lib/server/zernio-inbox-persistence"
import { restoreContactOnInbound } from "@/lib/server/services/contact/contact.repository"
import { ensureLeadForConversation } from "@/lib/server/services/inbox-lead-bridge"
import { Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"

export interface ZernioInboxSyncResult {
  accounts: number
  conversations: number
  messages: number
  errors: string[]
  rateLimited: boolean
  /** Boshqa jarayon shu akkauntni sync qilayotgani uchun o'tkazib yuborilganlar. */
  skippedLocked: number
}
const ZERNIO_DEBUG_INBOX = process.env.ZERNIO_DEBUG_INBOX === "1"

const ZERNIO_SYNC_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  // Uzilishdan keyin bitta tranzaksiyaga bir necha sahifa (500 tagacha) xabar tushadi.
  timeout: 60_000,
} as const

// shortcut: bitta sync'da chatga ko'pi bilan 5 sahifa, bundan uzoq uzilishda eng eski xabarlar
// tushib qoladi; shunday holat uchrasa limitni oshiring.
const ZERNIO_MAX_MESSAGE_PAGES = 5
// shortcut: bitta sync'da ko'pi bilan 5 sahifa chat, bundan ko'pi o'zgargan bo'lsa eng eskilari
// keyingi xabarigacha ko'rinmaydi; shunday holat uchrasa limitni oshiring.
const ZERNIO_MAX_CONVERSATION_PAGES = 5
/** Operator javobi lastMessageAt'ni hali sync qilinmagan mijoz xabaridan oldinga surishi mumkin. */
const ZERNIO_LIVE_MESSAGE_GRACE_MS = 15 * 60_000
/** Birinchi marta ko'rilgan chatda faqat shu davrdagi xabarlar yangi, qolgani import qilingan tarix. */
const ZERNIO_NEW_CHAT_LIVE_WINDOW_MS = 24 * 60 * 60_000

type ZernioSyncAccountRecord = ZernioSyncChannelAccount & Pick<ChannelAccount, "createdAt">

// ─── Per-account sync lock ───────────────────────────────────────────────────
// Webhook (har bir event) va cron/worker bir xil akkauntni parallel sync
// qilmasligi uchun Redis SET NX PX + token bilan lock. Lock band bo'lsa:
//  - webhook-trigger (channelAccountId) "dirty" belgisini qo'yadi va lock egasi
//    sync'ni yana bir marta (MAX_DIRTY_RERUNS gacha) takrorlaydi;
//  - cron/global sync shunchaki o'tkazib yuboradi (egasi allaqachon sync qilyapti).
// Redis ishlamasa lock'siz davom etamiz (avvalgi xatti-harakat) — sync to'xtamaydi.

const ZERNIO_SYNC_LOCK_PREFIX = "zernio:inbox-sync:lock:"
const ZERNIO_SYNC_DIRTY_PREFIX = "zernio:inbox-sync:dirty:"
const ZERNIO_SYNC_LOCK_TTL_MS = 5 * 60_000
const ZERNIO_SYNC_DIRTY_TTL_MS = 10 * 60_000
const ZERNIO_SYNC_MAX_DIRTY_RERUNS = 2

const RELEASE_LOCK_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end"
const REFRESH_LOCK_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end"

type ZernioSyncLock = { key: string; token: string }

type AcquireLockResult =
  | { status: "acquired"; lock: ZernioSyncLock }
  | { status: "busy" }
  | { status: "unavailable" }

async function acquireZernioSyncLock(channelAccountId: string): Promise<AcquireLockResult> {
  const key = `${ZERNIO_SYNC_LOCK_PREFIX}${channelAccountId}`
  const token = randomUUID()
  try {
    const result = await redis.set(key, token, { px: ZERNIO_SYNC_LOCK_TTL_MS, nx: true })
    return result === "OK" ? { status: "acquired", lock: { key, token } } : { status: "busy" }
  } catch (error) {
    logger.warn(
      { err: error, channelAccountId },
      "[zernio] inbox sync lock unavailable (redis) — syncing without lock"
    )
    return { status: "unavailable" }
  }
}

async function releaseZernioSyncLock(lock: ZernioSyncLock): Promise<void> {
  try {
    await redis.eval(RELEASE_LOCK_SCRIPT, [lock.key], [lock.token])
  } catch (error) {
    logger.warn({ err: error, key: lock.key }, "[zernio] failed to release inbox sync lock")
  }
}

async function refreshZernioSyncLock(lock: ZernioSyncLock): Promise<void> {
  try {
    await redis.eval(REFRESH_LOCK_SCRIPT, [lock.key], [lock.token, String(ZERNIO_SYNC_LOCK_TTL_MS)])
  } catch (error) {
    logger.warn({ err: error, key: lock.key }, "[zernio] failed to refresh inbox sync lock")
  }
}

async function markZernioSyncDirty(channelAccountId: string): Promise<void> {
  try {
    await redis.set(`${ZERNIO_SYNC_DIRTY_PREFIX}${channelAccountId}`, "1", {
      px: ZERNIO_SYNC_DIRTY_TTL_MS,
    })
  } catch (error) {
    logger.warn({ err: error, channelAccountId }, "[zernio] failed to mark inbox sync dirty")
  }
}

/** Dirty belgisini atomik o'qib-o'chiradi (DEL o'chirilgan kalitlar sonini qaytaradi). */
async function consumeZernioSyncDirty(channelAccountId: string): Promise<boolean> {
  try {
    return (await redis.del(`${ZERNIO_SYNC_DIRTY_PREFIX}${channelAccountId}`)) > 0
  } catch (error) {
    logger.warn({ err: error, channelAccountId }, "[zernio] failed to read inbox sync dirty flag")
    return false
  }
}

/**
 * `run` ni akkaunt lock'i ostida bajaradi. Lock band bo'lsa "skipped" qaytaradi.
 * `run` ga lock TTL'ini uzaytiruvchi heartbeat beriladi (uzoq sync'lar uchun).
 */
export async function runWithZernioAccountSyncLock(
  channelAccountId: string,
  options: { markDirtyIfBusy: boolean },
  run: (heartbeat: () => Promise<void>) => Promise<void>
): Promise<"ran" | "skipped"> {
  let acquired = await acquireZernioSyncLock(channelAccountId)

  if (acquired.status === "busy") {
    if (!options.markDirtyIfBusy) return "skipped"
    await markZernioSyncDirty(channelAccountId)
    // Lock egasi dirty'ni oxirgi marta tekshirib bo'lib, endi lock'ni
    // bo'shatayotgan bo'lishi mumkin — bir marta qayta urinib ko'ramiz, aks
    // holda belgilangan dirty keyingi sync'gacha "osilib" qolardi.
    acquired = await acquireZernioSyncLock(channelAccountId)
    if (acquired.status === "busy") return "skipped"
  }

  if (acquired.status === "unavailable") {
    await run(async () => {})
    return "ran"
  }

  const { lock } = acquired
  const heartbeat = () => refreshZernioSyncLock(lock)
  try {
    // Oldingi (lock band bo'lgan paytdagi) dirty belgisi shu sync bilan qoplanadi.
    await consumeZernioSyncDirty(channelAccountId)
    await run(heartbeat)

    for (let rerun = 0; rerun < ZERNIO_SYNC_MAX_DIRTY_RERUNS; rerun += 1) {
      if (!(await consumeZernioSyncDirty(channelAccountId))) break
      await heartbeat()
      await run(heartbeat)
    }
  } finally {
    await releaseZernioSyncLock(lock)
  }
  return "ran"
}

// ─── Round-robin cursor ──────────────────────────────────────────────────────
// Cron/worker har safar `limitAccounts` ta akkauntni oladi; keyingi safar
// oxirgi ko'rilgan akkauntdan keyingisidan davom etadi (id bo'yicha), oxiriga
// yetganda boshiga qaytadi. Shu tariqa BARCHA ulangan akkauntlar navbat bilan
// sync bo'ladi. Redis ishlamasa boshidan boshlaymiz.

const ZERNIO_SYNC_CURSOR_KEY = "zernio:inbox-sync:cursor"
const ZERNIO_SYNC_CURSOR_TTL_SECONDS = 7 * 24 * 60 * 60

function zernioSyncCursorKey(workspaceId: string | undefined): string {
  return workspaceId ? `${ZERNIO_SYNC_CURSOR_KEY}:ws:${workspaceId}` : ZERNIO_SYNC_CURSOR_KEY
}

async function readZernioSyncCursor(key: string): Promise<string | null> {
  try {
    const value = await redis.get<string>(key)
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
  } catch (error) {
    logger.warn({ err: error, key }, "[zernio] failed to read inbox sync cursor — starting from beginning")
    return null
  }
}

async function writeZernioSyncCursor(key: string, value: string): Promise<void> {
  try {
    await redis.set(key, value, { ex: ZERNIO_SYNC_CURSOR_TTL_SECONDS })
  } catch (error) {
    logger.warn({ err: error, key }, "[zernio] failed to persist inbox sync cursor")
  }
}

function uniqueSocialAccountAttempts(account: ZernioSyncChannelAccount): string[] {
  const credentials = readZernioCredentials(account.credentials)
  return [
    ...new Set(
      [
        credentials.zernioSocialAccountId ?? undefined,
        account.externalId ?? undefined,
        credentials.zernioAccountId ?? undefined,
      ].filter(
        (value): value is string =>
          typeof value === "string" && value.trim().length > 0
      )
    ),
  ].map((item) => item.trim())
}

function isZernioRateLimitError(error: Error): boolean {
  // Matn bo'yicha tekshirilmaydi: ID'sida "429" bor chatning doimiy xatosi qolgan chatlarni to'xtatib qo'yardi.
  return error instanceof ZernioInboxRateLimitError
}

async function listInboxConversationsWithAccountFallback(params: {
  apiKey: string
  platform: ZernioInboxPlatform
  conversationLimit: number
  attempts: string[]
  profileId: string | null | undefined
}): Promise<{ firstPage: Awaited<ReturnType<typeof listInboxConversations>>; inboxSocialAccountId: string }> {
  const attempts = params.attempts
  let inboxSocialAccountId = attempts[0]
  let conversations = await listInboxConversations(params.apiKey, {
    platform: params.platform,
    accountId: inboxSocialAccountId,
    limit: params.conversationLimit,
    sortOrder: "desc",
    ...(params.profileId ? { profileId: params.profileId } : {}),
  })

  for (let i = 1; i < attempts.length && conversations.data.length === 0; i += 1) {
    inboxSocialAccountId = attempts[i]
    conversations = await listInboxConversations(params.apiKey, {
      platform: params.platform,
      accountId: inboxSocialAccountId,
      limit: params.conversationLimit,
      sortOrder: "desc",
      ...(params.profileId ? { profileId: params.profileId } : {}),
    })
  }

  return { firstPage: conversations, inboxSocialAccountId }
}

function logZernioInboxConversationsSnapshot(params: {
  workspaceId: string
  channelAccountId: string
  provider: Provider
  platform: ZernioInboxPlatform
  inboxSocialAccountId: string
  conversations: ZernioInboxConversation[]
  limit: number
}): void {
  if (!ZERNIO_DEBUG_INBOX) return
  if (params.provider !== Provider.instagram && params.provider !== Provider.facebook) return

  const data = params.conversations.slice(0, params.limit).map((item) => ({
    id: item.id,
    platform: item.platform,
    accountId: item.accountId,
    participantId: item.participantId,
    hasAccountUsername: Boolean(item.accountUsername),
    hasParticipantName: Boolean(item.participantName),
    hasParticipantUsername: Boolean(item.participantUsername),
    hasParticipantPicture: Boolean(item.participantPicture),
    hasParticipantVerifiedType: Boolean(item.participantVerifiedType),
    hasLastMessage: Boolean(item.lastMessage),
    updatedTime: item.updatedTime ?? item.lastMessageAt ?? null,
    status: item.status,
    unreadCount: item.unreadCount,
    hasUrl: Boolean(item.url),
    hasInstagramProfile: Boolean(item.instagramProfile),
  }))

  logger.info(
    {
      workspaceId: params.workspaceId,
      channelAccountId: params.channelAccountId,
      provider: params.provider,
      platform: params.platform,
      inboxSocialAccountId: params.inboxSocialAccountId,
      total: params.conversations.length,
      snapshot: {
        data,
      },
    },
    "[zernio][debug] list-inbox-conversations snapshot"
  )
}

function emitMessageReceivedRealtime(workspaceId: string, conversationId: string, outcome: SyncZernioMessageOutcome) {
  const row = outcome.newRealtimeMessage
  if (!row) return

  void broadcastRealtime(workspaceId, {
    type: "message.received",
    payload: {
      conversationId,
      messageId: row.id,
      message: {
        id: row.id,
        text: row.text ?? undefined,
        direction: row.direction,
        mediaUrl: row.mediaUrl,
        mediaType: row.mediaType,
        mediaGroupId: row.mediaGroupId ?? undefined,
        hasMedia: row.hasMedia,
        createdAt: row.createdAt.toISOString(),
      },
      sourceTs: row.createdAt.getTime(),
    },
  }).catch((err: unknown) => {
    logger.warn(
      { err, workspaceId, conversationId },
      "[zernio] message.received broadcast failed"
    )
  })
}

/** Saqlangan xabar o'qilgani, tahrirlangani yoki o'chirilganini ochiq Inbox sahifalariga yetkazadi. */
function broadcastChangedMessages(
  workspaceId: string,
  conversationId: string,
  outcomes: SyncZernioMessageOutcome[]
): void {
  const changed = outcomes.flatMap((outcome) => outcome.changedMessage ?? [])
  const messageIds = changed.flatMap((message) => (message.read ? message.ids : []))
  const deletedMessageIds = changed.flatMap((message) => (message.deleted ? message.ids : []))
  const editedMessages = changed.flatMap(({ deleted, editedText, ids }) =>
    deleted || editedText === undefined ? [] : ids.map((id) => ({ id, text: editedText }))
  )

  const events: RealtimeEvent[] = []
  if (messageIds.length > 0) {
    events.push({ type: "message.read", payload: { conversationId, messageIds } })
  }
  if (deletedMessageIds.length > 0 || editedMessages.length > 0) {
    events.push({
      type: "conversation_updated",
      payload: { conversationId, editedMessages, deletedMessageIds },
    })
  }
  for (const event of events) {
    void broadcastRealtime(workspaceId, event).catch((err: unknown) => {
      logger.warn({ err, workspaceId, conversationId }, "[zernio] changed messages broadcast failed")
    })
  }
}

/** Boshqa kanallardagi kabi: timeline yozuvi va avtomatlashtirishlarni ishga tushiruvchi event. */
async function announceIncomingMessage(
  account: ZernioSyncChannelAccount,
  conversationId: string,
  externalChatId: string,
  outcome: SyncZernioMessageOutcome
): Promise<void> {
  const row = outcome.newRealtimeMessage
  if (!row) return

  await recordTimelineEvent({
    workspaceId: account.workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversationId,
    type: `message.received.${account.provider.toLowerCase()}`,
    payload: {
      messageId: row.id,
      text: row.text,
      mediaUrl: row.mediaUrl,
      mediaType: row.mediaType,
      chatId: externalChatId,
      mediaGroupId: row.mediaGroupId,
    },
  })
  await emitEvent({
    name: "message.received",
    workspaceId: account.workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversationId,
    payload: { conversationId, messageId: row.id, channel: account.provider },
  })
}

/**
 * Chatning eng yangi xabarlari, eskisidan yangisiga tartiblangan. Lokal mavjud chat uchun oldin
 * saqlangan xabargacha sahifalab o'qiladi, birinchi importda bitta sahifa olinadi.
 */
async function fetchLatestMessages(params: {
  apiKey: string
  account: ZernioSyncChannelAccount
  socialAccountId: string
  zernioConversationId: string
  limit: number
  known: boolean
  heartbeat?: () => Promise<void>
}): Promise<{ messages: ZernioMessagePart[]; storedIds: Set<string>; temporaryMediaIds: Set<string> }> {
  const newestFirst: ZernioMessagePart[] = []
  const storedIds = new Set<string>()
  const temporaryMediaIds = new Set<string>()
  let cursor: string | undefined

  for (let page = 0; page < ZERNIO_MAX_MESSAGE_PAGES; page += 1) {
    const { messages, pagination } = await listInboxConversationMessages(
      params.apiKey,
      params.zernioConversationId,
      {
        accountId: params.socialAccountId,
        limit: params.limit,
        cursor,
        sortOrder: "desc",
      }
    )
    const parts = messages.flatMap((message) => splitZernioMessageAttachments(message).reverse())
    newestFirst.push(...parts)

    const oldest = messages[messages.length - 1]
    if (!params.known || !oldest) break

    const stored = await prisma.message.findMany({
      where: {
        workspaceId: params.account.workspaceId,
        conversation: {
          channelAccountId: params.account.id,
          externalChatId: params.zernioConversationId,
        },
        externalMessageId: { in: parts.map((message) => message.id) },
      },
      select: { externalMessageId: true, mediaUrl: true },
    })
    for (const row of stored) {
      if (!row.externalMessageId) continue
      storedIds.add(row.externalMessageId)
      if (row.mediaUrl && !isOwnStorageUrl(params.account.workspaceId, row.mediaUrl)) {
        temporaryMediaIds.add(row.externalMessageId)
      }
    }

    // CRM'dan yuborilgan xabar sync'siz ham saqlanadi, shuning uchun chegarani mijoz xabari belgilaydi.
    const boundary = messages.findLast((message) => message.direction === "incoming") ?? oldest
    cursor = pagination?.nextCursor ?? undefined
    if (!cursor || storedIds.has(boundary.id)) break
    await params.heartbeat?.()
  }

  return { messages: newestFirst.reverse(), storedIds, temporaryMediaIds }
}

async function syncAccountConversations(
  account: ZernioSyncAccountRecord,
  result: ZernioInboxSyncResult,
  input: {
    conversationLimit: number
    messageLimit: number
    heartbeat?: () => Promise<void>
  }
): Promise<void> {
  const config = getZernioChannelConfig(account)
  if (!config) return

  const attempts = uniqueSocialAccountAttempts(account)
  if (attempts.length === 0) return

  const { firstPage, inboxSocialAccountId } = await listInboxConversationsWithAccountFallback({
    apiKey: config.apiKey,
    platform: config.platform,
    conversationLimit: input.conversationLimit,
    attempts,
    profileId: config.profileId ?? undefined,
  })

  logZernioInboxConversationsSnapshot({
    workspaceId: account.workspaceId,
    channelAccountId: account.id,
    provider: account.provider,
    platform: config.platform,
    inboxSocialAccountId,
    conversations: firstPage.data,
    limit: 20,
  })

  // Rate limit'ni kamaytirish uchun avval qaysi conversation'lar yangilangani
  // aniqlaymiz — agar local lastMessageAt >= zernio updatedTime bo'lsa,
  // shu suhbat uchun message API'siga so'rov yubormaymiz.
  const localConversationMap = new Map<
    string,
    { lastMessageAt: Date | null; contactName: string | null }
  >()
  const isUnchanged = (row: ZernioInboxConversation): boolean => {
    const remoteUpdatedAt = row.updatedTime ?? row.lastMessageAt
    const localUpdatedAt = localConversationMap.get(row.id)?.lastMessageAt
    return Boolean(
      remoteUpdatedAt && localUpdatedAt && new Date(remoteUpdatedAt).getTime() <= localUpdatedAt.getTime()
    )
  }

  const pages: ZernioInboxConversation[][] = []
  let page = firstPage
  for (;;) {
    pages.push(page.data)
    const localConversations = await prisma.conversation.findMany({
      where: {
        workspaceId: account.workspaceId,
        channelAccountId: account.id,
        externalChatId: { in: page.data.map((row) => row.id) },
      },
      select: {
        externalChatId: true,
        lastMessageAt: true,
        contact: { select: { name: true } },
      },
    })
    for (const row of localConversations) {
      localConversationMap.set(row.externalChatId, {
        lastMessageAt: row.lastMessageAt ?? null,
        contactName: row.contact?.name ?? null,
      })
    }

    // Ro'yxat yangisidan eskisiga tartiblangan: sahifaning oxirgi chati o'zgarmagan bo'lsa, keyingilari ham ma'lum.
    const oldest = page.data[page.data.length - 1]
    const cursor = page.pagination?.nextCursor
    if (!cursor || !oldest || isUnchanged(oldest) || pages.length >= ZERNIO_MAX_CONVERSATION_PAGES) break
    await input.heartbeat?.()
    try {
      page = await listInboxConversations(config.apiKey, {
        platform: config.platform,
        accountId: inboxSocialAccountId,
        limit: input.conversationLimit,
        sortOrder: "desc",
        cursor,
        ...(config.profileId ? { profileId: config.profileId } : {}),
      })
    } catch (error) {
      // O'qilgan sahifalardagi yangi xabarlar kutib qolmasin. Oxirgi chat keyingi sync'ga qoldiriladi:
      // u hali "o'zgargan" bo'lib turgani uchun keyingi sync bu sahifani yana so'raydi.
      logger.warn({ err: error, channelAccountId: account.id }, "Zernio inbox sync: next conversation page failed")
      pages[pages.length - 1] = page.data.slice(0, -1)
      break
    }
  }
  // Eski sahifadan boshlanadi: sync yarmida to'xtasa birinchi sahifa yangiligicha qoladi va keyingi sync davom etadi.
  const conversationRows = pages.reverse().flat()

  const syncConversation = async (zernioConversation: ZernioInboxConversation): Promise<void> => {
    // Uzoq davom etadigan sync (429 backoff) paytida lock muddati tugab
    // qolmasligi uchun har bir suhbat oldidan TTL'ni yangilaymiz.
    await input.heartbeat?.()

    const providerName =
      account.provider.charAt(0).toUpperCase() + account.provider.slice(1)
    const leadSource = await ensureLeadSource(
      account.workspaceId,
      account.provider.toLowerCase(),
      providerName
    )

    const localConversation = localConversationMap.get(zernioConversation.id) ?? null
    const localUpdatedAt = localConversation?.lastMessageAt ?? null
    const needsSenderNameBackfill =
      !hasUsableZernioParticipantIdentity(zernioConversation) &&
      isZernioPlaceholderName(localConversation?.contactName)

    if (isUnchanged(zernioConversation)) {
      // Yangi xabar yo'q — message API'ga kirmaymiz, ammo contact'da
      // mavjud bo'lishi mumkin bo'lgan participantName/avatar backfill'ini
      // yana ham bir martalik update qilamiz (engil tx).
      let conversationForContact = zernioConversation
      if (needsSenderNameBackfill) {
        const messagesResponse = await listInboxConversationMessages(
          config.apiKey,
          zernioConversation.id,
          {
            accountId: inboxSocialAccountId,
            limit: Math.min(input.messageLimit, 20),
            sortOrder: "desc",
          }
        )
        conversationForContact = zernioConversationWithSenderNameFallback(
          zernioConversation,
          messagesResponse.messages
        )
      }

      await prisma.$transaction(async (tx) => {
        await ensureZernioContact(tx, account, conversationForContact, leadSource.id)
      }, ZERNIO_SYNC_TRANSACTION_OPTIONS)
      return
    }

    const { messages, storedIds, temporaryMediaIds } = await fetchLatestMessages({
      apiKey: config.apiKey,
      account,
      socialAccountId: inboxSocialAccountId,
      zernioConversationId: zernioConversation.id,
      limit: input.messageLimit,
      known: localConversation !== null,
      heartbeat: input.heartbeat,
    })
    const conversationForContact = zernioConversationWithSenderNameFallback(
      zernioConversation,
      messages
    )
    const copiedMedia = await copyZernioMessageMedia({
      apiKey: config.apiKey,
      socialAccountId: inboxSocialAccountId,
      account,
      zernioConversationId: zernioConversation.id,
      messages: messages.filter((message) => !storedIds.has(message.id)),
      retryMessages: messages.filter((message) => temporaryMediaIds.has(message.id)),
      heartbeat: input.heartbeat,
    })

    // Import qilingan eski tarix o'qilmagan deb sanalmaydi va avtomatlashtirishni ishga tushirmaydi.
    const liveSince = localConversation
      ? (localUpdatedAt?.getTime() ?? 0) - ZERNIO_LIVE_MESSAGE_GRACE_MS
      : Math.max(account.createdAt.getTime(), Date.now() - ZERNIO_NEW_CHAT_LIVE_WINDOW_MS)
    const isLive = (outcome: SyncZernioMessageOutcome) =>
      outcome.newRealtimeMessage !== undefined &&
      outcome.newRealtimeMessage.createdAt.getTime() > liveSince

    const txResult = await prisma.$transaction(
      async (tx) => {
        const contactId = await ensureZernioContact(
          tx,
          account,
          conversationForContact,
          leadSource.id
        )
        const conversation = await upsertZernioConversation(
          tx,
          account,
          conversationForContact,
          contactId
        )
        const realtimeOutcomes: SyncZernioMessageOutcome[] = []
        const changedOutcomes: SyncZernioMessageOutcome[] = []

        for (const message of messages) {
          const outcome = await syncZernioMessage(
            tx,
            account,
            conversation.id,
            message,
            copiedMedia.get(message.id)
          )
          if (outcome.newRealtimeMessage) {
            realtimeOutcomes.push(outcome)
          }
          if (outcome.changedMessage) changedOutcomes.push(outcome)
        }
        // CRM'da o'chirilgan chat faqat unda yangi xabar paydo bo'lganda ro'yxatga qaytadi.
        if (conversation.deletedAt && realtimeOutcomes.some(isLive)) {
          await tx.conversation.update({ where: { id: conversation.id }, data: { deletedAt: null } })
        }
        const newIncoming = realtimeOutcomes.filter(
          (outcome) => outcome.createdIncoming && isLive(outcome)
        )
        // Remote "archived" holati yangi kiruvchi xabarni Inbox'dan yashirmasin.
        // Birinchi importda (lokal suhbat yo'q) remote arxiv holati saqlanadi.
        const reopened =
          localConversation !== null && zernioConversation.status === "archived" && newIncoming.length > 0
        if (reopened) {
          await tx.conversation.update({
            where: { id: conversation.id },
            data: { archivedAt: null },
          })
        }
        // Yangi yaratilgan suhbat sonini Zernio'dan oladi, mavjudida esa CRM o'zi sanaydi.
        const lastIncomingAt = newIncoming[newIncoming.length - 1]?.newRealtimeMessage?.createdAt
        if (lastIncomingAt) {
          await tx.conversation.update({
            where: { id: conversation.id },
            data: {
              ...(localConversation && { unreadCount: { increment: newIncoming.length } }),
              ...startConversationSla(lastIncomingAt),
            },
          })
        }
        const liveContactId = lastIncomingAt
          ? await restoreContactOnInbound(
              { workspaceId: account.workspaceId, contactId, provider: account.provider },
              tx
            )
          : contactId
        if (liveContactId !== contactId) {
          await tx.conversation.update({ where: { id: conversation.id }, data: { contactId: liveContactId } })
        }
        return {
          conversationId: conversation.id,
          contactId: liveContactId,
          realtimeOutcomes,
          changedOutcomes,
          reopened,
        }
      },
      ZERNIO_SYNC_TRANSACTION_OPTIONS
    )

    if (txResult.reopened) {
      // Remote holat "archived" qolsa keyingi sync suhbatni yana arxivlab qo'yadi.
      setZernioConversationStatus({
        account,
        conversationId: zernioConversation.id,
        status: "active",
      }).catch((error) => {
        logger.warn(
          { err: error, conversationId: txResult.conversationId },
          "[zernio] failed to mirror reopened conversation status"
        )
      })
    }

    result.conversations += 1
    result.messages += messages.length

    // Import qilingan eski tarix lid ham ochmaydi, ochiq sahifalarda "yangi xabar" bo'lib ham ko'rinmaydi.
    const liveOutcomes = txResult.realtimeOutcomes.filter(isLive)

    // Centralized rejimda yangi suhbat uchun avtomatik UNASSIGNED Lead yaratamiz.
    // Per-user rejimda ensureLeadForConversation hech narsa qilmaydi.
    if (liveOutcomes.some((outcome) => outcome.createdIncoming)) {
      await ensureLeadForConversation({
        workspaceId: account.workspaceId,
        conversationId: txResult.conversationId,
        contactId: txResult.contactId,
        provider: account.provider,
      })
    }

    for (const outcome of liveOutcomes) {
      if (outcome.createdIncoming && !outcome.isExtraAttachment) {
        await announceIncomingMessage(
          account,
          txResult.conversationId,
          zernioConversation.id,
          outcome
        )
      }
    }

    for (const outcome of liveOutcomes) {
      emitMessageReceivedRealtime(
        account.workspaceId,
        txResult.conversationId,
        outcome
      )
    }
    broadcastChangedMessages(account.workspaceId, txResult.conversationId, txResult.changedOutcomes)

    // WhatsApp'dagi kabi: telefondan javob berilgan suhbat o'qilgan hisoblanadi.
    const lastLiveMessage = liveOutcomes[liveOutcomes.length - 1]?.newRealtimeMessage
    if (lastLiveMessage?.direction === "out") {
      await resetConversationUnreadCountByConversationId({
        workspaceId: account.workspaceId,
        conversationId: txResult.conversationId,
        source: "zernio_outgoing_activity",
      })
      await stopConversationSla(
        { workspaceId: account.workspaceId, id: txResult.conversationId },
        lastLiveMessage.createdAt
      )
    }
  }

  for (const zernioConversation of conversationRows) {
    try {
      await syncConversation(zernioConversation)
    } catch (error) {
      // Limit tugagan bo'lsa qolgan chatlarga so'rov yuborish befoyda, boshqa xato esa faqat shu chatniki.
      if (!(error instanceof Error) || isZernioRateLimitError(error)) throw error
      result.errors.push(`${account.id}/${zernioConversation.id}: ${error.message}`)
      logger.warn(
        { err: error, channelAccountId: account.id, externalChatId: zernioConversation.id },
        "[zernio] conversation sync failed"
      )
    }
  }
}

/** Voqea kelgan xabar odatda chatning oxirgilari orasida bo'ladi. */
const ZERNIO_REFRESH_MESSAGE_LIMIT = 100

/**
 * Mijoz xabarni o'qiganda, tahrirlaganda yoki o'chirganda chatning vaqti o'zgarmaydi va oddiy sync uni
 * o'tkazib yuboradi. Shuning uchun shu chatning CRM'da saqlangan oxirgi xabarlari alohida yangilanadi.
 */
export async function refreshZernioConversationMessages(input: {
  workspaceId: string
  channelAccountId: string
  /** Webhook'dagi chat identifikatorlari: CRM'da ulardan bittasi `externalChatId` bo'lib turadi. */
  externalChatIds: string[]
}): Promise<void> {
  const [account, conversation] = await Promise.all([
    prisma.channelAccount.findFirst({
      where: { id: input.channelAccountId, workspaceId: input.workspaceId },
    }),
    prisma.conversation.findFirst({
      where: {
        workspaceId: input.workspaceId,
        channelAccountId: input.channelAccountId,
        externalChatId: { in: input.externalChatIds },
      },
      select: { id: true, externalChatId: true },
    }),
  ])
  const config = account ? getZernioChannelConfig(account) : null
  if (!account || !config || !conversation) return

  const { messages } = await listInboxConversationMessages(config.apiKey, conversation.externalChatId, {
    accountId: config.accountId,
    limit: ZERNIO_REFRESH_MESSAGE_LIMIT,
    sortOrder: "desc",
  })
  // Sync ham eskisidan yangisiga yozadi: teskari tartibda bir vaqtdagi ikki tranzaksiya bir-birini kutib qolardi.
  const parts = messages.reverse().flatMap(splitZernioMessageAttachments)
  const stored = await prisma.message.findMany({
    where: {
      workspaceId: input.workspaceId,
      conversationId: conversation.id,
      externalMessageId: { in: parts.map((message) => message.id) },
    },
    select: { externalMessageId: true },
  })
  // Hali saqlanmagan xabarni sync yozadi: o'qilmaganlar soni, lid va avtomatlashtirish o'sha yerda.
  const storedIds = new Set(stored.map((row) => row.externalMessageId))

  const outcomes = await prisma.$transaction(async (tx) => {
    const results: SyncZernioMessageOutcome[] = []
    for (const message of parts) {
      if (storedIds.has(message.id)) {
        results.push(await syncZernioMessage(tx, account, conversation.id, message))
      }
    }
    return results
  }, ZERNIO_SYNC_TRANSACTION_OPTIONS)

  if (!outcomes.some((outcome) => outcome.changedMessage)) return
  await invalidateConversationsCache(input.workspaceId)
  broadcastChangedMessages(input.workspaceId, conversation.id, outcomes)
}

export async function syncConnectedZernioInboxes(input: {
  workspaceId?: string
  channelAccountId?: string
  limitAccounts?: number
  conversationLimit?: number
  messageLimit?: number
} = {}): Promise<ZernioInboxSyncResult> {
  const result: ZernioInboxSyncResult = {
    accounts: 0,
    conversations: 0,
    messages: 0,
    errors: [],
    rateLimited: false,
    skippedLocked: 0,
  }

  // `status = disconnected` (soft-disconnect) akkauntlar bu filtrdan o'tmaydi.
  const baseWhere = {
    provider: { in: [Provider.instagram, Provider.facebook] },
    status: { in: ["connected", "active"] },
  } satisfies Prisma.ChannelAccountWhereInput

  let rows: ZernioSyncAccountRecord[]
  let cursorKey: string | null = null

  if (input.channelAccountId) {
    const one = await prisma.channelAccount.findFirst({
      where: {
        ...baseWhere,
        id: input.channelAccountId,
        ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
      },
    })
    rows = one ? [one] : []
  } else {
    cursorKey = zernioSyncCursorKey(input.workspaceId)
    rows = await loadZernioSyncBatch({
      where: {
        ...baseWhere,
        ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
        // Faqat Zernio orqali ulangan akkauntlar (to'g'ridan-to'g'ri Meta
        // akkauntlari batch o'rnini egallamasligi uchun).
        credentials: { path: ["zernioApiKey"], equals: true },
      },
      batchSize: Math.max(1, input.limitAccounts ?? 25),
      cursorKey,
    })
  }

  let lastAttemptedId: string | null = null

  try {
    for (const account of rows) {
      lastAttemptedId = account.id
      if (!getZernioChannelConfig(account)) continue
      try {
        const outcome = await runWithZernioAccountSyncLock(
          account.id,
          // Webhook-trigger: lock band bo'lsa egasi qayta sync qilsin.
          { markDirtyIfBusy: Boolean(input.channelAccountId) },
          async (heartbeat) => {
            await syncAccountConversations(account, result, {
              conversationLimit: input.conversationLimit ?? 50,
              messageLimit: input.messageLimit ?? 100,
              heartbeat,
            })
            await invalidateConversationsCache(account.workspaceId)
          }
        )
        if (outcome === "skipped") {
          result.skippedLocked += 1
          continue
        }
        result.accounts += 1
      } catch (error) {
        result.accounts += 1
        const message = error instanceof Error ? error.message : "Zernio inbox sync failed"
        result.errors.push(`${account.id}: ${message}`)
        if (error instanceof Error && isZernioRateLimitError(error)) {
          result.rateLimited = true
        }
        logger.warn({ err: error, channelAccountId: account.id }, "[zernio] inbox sync failed")
        if (result.rateLimited) break
      }
    }
  } finally {
    // Keyingi run oxirgi urinilgan akkauntdan keyin davom etadi (rate-limit'da
    // to'xtagan bo'lsak ham — aks holda bitta "og'ir" akkaunt navbatni to'sib qo'yardi).
    if (cursorKey && lastAttemptedId) {
      await writeZernioSyncCursor(cursorKey, lastAttemptedId)
    }
  }

  return result
}

async function loadZernioSyncBatch(params: {
  where: Prisma.ChannelAccountWhereInput
  batchSize: number
  cursorKey: string
}): Promise<ZernioSyncAccountRecord[]> {
  const cursor = await readZernioSyncCursor(params.cursorKey)

  const head = await prisma.channelAccount.findMany({
    where: cursor ? { AND: [params.where, { id: { gt: cursor } }] } : params.where,
    orderBy: { id: "asc" },
    take: params.batchSize,
  })

  if (!cursor || head.length >= params.batchSize) {
    return head
  }

  // Oxiriga yetdik — boshidan davom etamiz (wrap-around). `id <= cursor`
  // bo'lgani uchun `head` bilan kesishmaydi.
  const wrapped = await prisma.channelAccount.findMany({
    where: { AND: [params.where, { id: { lte: cursor } }] },
    orderBy: { id: "asc" },
    take: params.batchSize - head.length,
  })

  return [...head, ...wrapped]
}
