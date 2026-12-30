/**
 * Utel service — orchestrates connecting/disconnecting Utel accounts
 * and configuring webhooks on Utel's side.
 */

import crypto from "crypto"

import { prisma } from "@/lib/server/db"
import { Provider } from "@/lib/shared/prisma-enums"
import { decryptSecret, encryptSecret } from "@/lib/server/crypto"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { logger } from "@/lib/server/logger"

import {
  buildWebhookConfig,
  deriveUtelEndpoints,
  utelGetCallHistory,
  utelListPsUsers,
  utelListWebhooks,
  utelLogin,
  utelSetWebhooks,
  utelTestConnection,
} from "./client"
import {
  isRejectedUtelLogin,
  UTEL_WEBHOOK_CONFIG_EVENTS,
  type UtelCallHistoryFilters,
  type UtelCallHistoryResponse,
  type UtelPsUserResource,
  type UtelWebhookConfig,
  type UtelWebhookConfigEvent,
  UtelApiError,
} from "./types"
import { normalizeUtelCallHistoryRecord } from "./payload"
import { persistUtelCallProjection, toInputJson } from "./projection"
import { isUtelOperatorMember } from "./extension-access"

/** Events we want to subscribe to by default */
const DEFAULT_WEBHOOK_EVENTS: UtelWebhookConfigEvent[] = [
  "call_started",
  "dial_started",
  "dial_answered",
  "dial_ended",
  "call_ended",
  "call_saved",
  "call_transferred",
]

const UTEL_CONFIG_EVENT_SET = new Set<string>(UTEL_WEBHOOK_CONFIG_EVENTS)

function generateWebhookSecret(): string {
  return crypto.randomBytes(24).toString("base64url")
}

function buildPublicWebhookUrl(webhookSecret: string): string {
  const base =
    process.env.PUBLIC_BASE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    ""
  if (!base) {
    throw new Error("PUBLIC_BASE_URL / NEXT_PUBLIC_APP_URL / APP_URL muhit o'zgaruvchisi sozlanmagan")
  }
  return `${base.replace(/\/+$/, "")}/api/public/utel/webhook/${webhookSecret}`
}

function errorMessage<T>(error: T): string {
  return error instanceof Error ? error.message : String(error)
}

function configuredEventsFromDb(events: string[]): UtelWebhookConfigEvent[] {
  return events.filter((event): event is UtelWebhookConfigEvent => UTEL_CONFIG_EVENT_SET.has(event))
}

function decryptAccessToken(encrypted: string | null): string {
  if (!encrypted) {
    throw new Error("Utel access token topilmadi. Akkauntni qayta ulang.")
  }
  return decryptSecret(encrypted)
}

function extensionFromPsUser(user: UtelPsUserResource): string | null {
  const value = user.number ?? user.extension ?? user.username ?? user.id
  const text = String(value).trim()
  return text.length > 0 ? text : null
}

function psUserTitle(user: UtelPsUserResource): string | null {
  const fullName = [user.first_name, user.last_name]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(" ")
  return user.title?.trim() || user.name?.trim() || fullName || user.email?.trim() || null
}

function psUserSipUsername(user: UtelPsUserResource): string | null {
  const value = user.username ?? user.number ?? user.extension ?? user.id
  const text = String(value).trim()
  return text.length > 0 ? text : null
}

function psUserSipPassword(user: UtelPsUserResource): string | null {
  const text = user.password?.trim()
  return text && text.length > 0 ? text : null
}

function psUserState(user: UtelPsUserResource): string | null {
  if (Array.isArray(user.state)) {
    const text = user.state.map((item) => item.trim()).filter(Boolean).join(", ")
    return text.length > 0 ? text : null
  }
  const text = user.state?.trim()
  return text && text.length > 0 ? text : null
}

async function readUtelAccount(workspaceId: string) {
  return prisma.utelAccount.findFirst({
    // "error" holati ham o'qiladi: keyingi urinish tokenni yangilab, akkauntni o'zi tiklaydi.
    where: { workspaceId, status: { not: "disconnected" } },
    include: {
      channelAccount: { select: { id: true, name: true, status: true, createdAt: true } },
    },
  })
}

/**
 * Utel'ning PUT'i barcha webhook'larni almashtiradi: ro'yxat o'qilmasa xato qaytadi va hech narsa yozilmaydi.
 * Faqat shu akkauntning manzili almashadi (webhook berilmasa — o'chadi): bitta ATS boshqa workspace'ga ham ulangan bo'lishi mumkin.
 */
async function replaceUtelWebhook(input: {
  apiBaseUrl: string
  token: string
  webhookSecret: string
  webhook?: UtelWebhookConfig
}) {
  const existing = await utelListWebhooks({ apiBaseUrl: input.apiBaseUrl, token: input.token })
  const others = existing.filter((w) => !w.url?.includes(`/api/public/utel/webhook/${input.webhookSecret}`))
  await utelSetWebhooks({
    apiBaseUrl: input.apiBaseUrl,
    token: input.token,
    webhooks: input.webhook ? [...others, input.webhook] : others,
  })
}

// ============================================
// CONNECT
// ============================================

interface ConnectInput {
  workspaceId: string
  subdomain: string // "utc1234" (without .utel.uz)
  email: string
  password: string
  name?: string // Display name for ChannelAccount
  defaultExtension?: string
  defaultOwnerUserId?: string
  events?: UtelWebhookConfigEvent[]
}

interface ConnectResult {
  success: boolean
  utelAccountId?: string
  channelAccountId?: string
  webhookUrl?: string
  error?: string
}

export async function connectUtelAccount(input: ConnectInput): Promise<ConnectResult> {
  const { workspaceId, subdomain, email, password } = input

  if (input.defaultOwnerUserId) {
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: input.defaultOwnerUserId } },
      select: { id: true },
    })
    if (!member) {
      return { success: false, error: "Tanlangan xodim workspace a'zosi emas" }
    }
  }

  // 1. Test credentials
  const test = await utelTestConnection({ subdomain, email, password })
  if (!test.ok) {
    return { success: false, error: test.error }
  }

  const { accessToken, apiBaseUrl, domain } = test

  // Check if there's already a Utel channel for this workspace
  const existing = await prisma.channelAccount.findFirst({
    where: { workspaceId, provider: Provider.utel },
    include: { utelAccount: true },
  })

  // 2. Webhook secret and URL. O'sha serverga qayta ulashda manzil saqlanadi:
  // Utel tomonini yangilab bo'lmasa ham, u yerda turgan eski manzil ishlayveradi.
  const webhookSecret =
    existing?.utelAccount?.domain === domain ? existing.utelAccount.webhookSecret : generateWebhookSecret()
  let webhookUrl: string
  try {
    webhookUrl = buildPublicWebhookUrl(webhookSecret)
  } catch (error) {
    return { success: false, error: errorMessage(error) }
  }

  const events = input.events ?? DEFAULT_WEBHOOK_EVENTS

  // 3. Create/upsert ChannelAccount + UtelAccount in DB
  const result = await prisma.$transaction(async (tx) => {
    let channelAccountId: string
    if (existing) {
      // Reuse existing channel account
      channelAccountId = existing.id
      await tx.channelAccount.update({
        where: { id: existing.id },
        data: {
          name: input.name ?? existing.name,
          externalId: domain,
          accessTokenEncrypted: encryptSecret(accessToken),
          status: "connected",
          disconnectedAt: null,
          credentials: toInputJson({ subdomain, domain, apiBaseUrl }),
        },
      })

      if (existing.utelAccount) {
        if (existing.utelAccount.domain !== domain) {
          // Boshqa Utel serveri: eski serverning extension va SIP parollari yangisiga aralashmasin.
          await tx.utelExtensionMapping.deleteMany({
            where: { workspaceId, utelAccountId: existing.utelAccount.id },
          })
        }
        await tx.utelAccount.update({
          where: { id: existing.utelAccount.id },
          data: {
            subdomain,
            domain,
            apiBaseUrl,
            email,
            passwordEncrypted: encryptSecret(password),
            accessTokenEncrypted: encryptSecret(accessToken),
            tokenObtainedAt: new Date(),
            webhookSecret,
            configuredEvents: events,
            webhookUrlConfigured: false, // will be set to true after Utel-side PUT succeeds
            defaultExtension: input.defaultExtension ?? null,
            defaultOwnerUserId: input.defaultOwnerUserId ?? null,
            status: "connected",
            lastError: null,
          },
        })
      } else {
        await tx.utelAccount.create({
          data: {
            workspaceId,
            channelAccountId,
            subdomain,
            domain,
            apiBaseUrl,
            email,
            passwordEncrypted: encryptSecret(password),
            accessTokenEncrypted: encryptSecret(accessToken),
            tokenObtainedAt: new Date(),
            webhookSecret,
            configuredEvents: events,
            defaultExtension: input.defaultExtension ?? null,
            defaultOwnerUserId: input.defaultOwnerUserId ?? null,
            status: "connected",
          },
        })
      }
    } else {
      const channel = await tx.channelAccount.create({
        data: {
          workspaceId,
          provider: Provider.utel,
          name: input.name ?? `Utel: ${subdomain}`,
          externalId: domain,
          accessTokenEncrypted: encryptSecret(accessToken),
          status: "connected",
          credentials: toInputJson({ subdomain, domain, apiBaseUrl }),
        },
      })
      channelAccountId = channel.id
      await tx.utelAccount.create({
        data: {
          workspaceId,
          channelAccountId,
          subdomain,
          domain,
          apiBaseUrl,
          email,
          passwordEncrypted: encryptSecret(password),
          accessTokenEncrypted: encryptSecret(accessToken),
          tokenObtainedAt: new Date(),
          webhookSecret,
          configuredEvents: events,
          defaultExtension: input.defaultExtension ?? null,
          defaultOwnerUserId: input.defaultOwnerUserId ?? null,
          status: "connected",
        },
      })
    }

    const utelAccount = await tx.utelAccount.findUniqueOrThrow({
      where: { channelAccountId },
    })
    return { channelAccountId, utelAccountId: utelAccount.id }
  })

  // 4. Configure webhooks on Utel side (PUT replaces all — careful!)
  // Best-effort: read existing webhooks first, replace only ours, preserve others
  let webhookConfigured = false
  let configError: string | undefined
  try {
    await replaceUtelWebhook({
      apiBaseUrl,
      token: accessToken,
      webhookSecret,
      webhook: buildWebhookConfig({ url: webhookUrl, events }),
    })
    webhookConfigured = true

    await prisma.utelAccount.update({
      where: { id: result.utelAccountId },
      data: { webhookUrlConfigured: true, lastSyncAt: new Date() },
    })
  } catch (error) {
    configError = errorMessage(error)
    logger.error(
      { err: error, workspaceId, utelAccountId: result.utelAccountId },
      "[utel] failed to configure webhooks on Utel side",
    )
    await prisma.utelAccount.update({
      where: { id: result.utelAccountId },
      data: { lastError: configError, webhookUrlConfigured: false },
    })
  }

  return {
    success: true,
    utelAccountId: result.utelAccountId,
    channelAccountId: result.channelAccountId,
    webhookUrl,
    error: webhookConfigured ? undefined : `Account ulandi, lekin webhook sozlash xatoligi: ${configError}`,
  }
}

// ============================================
// DISCONNECT
// ============================================

export async function disconnectUtelAccount(input: {
  workspaceId: string
  channelAccountId: string
}): Promise<{ success: boolean; error?: string }> {
  const utelAccount = await prisma.utelAccount.findFirst({
    where: { workspaceId: input.workspaceId, channelAccountId: input.channelAccountId },
  })
  if (!utelAccount) {
    return { success: false, error: "Utel account not found" }
  }

  // Try to remove our webhook from Utel side (best-effort)
  if (utelAccount.accessTokenEncrypted) {
    try {
      await withUtelToken(utelAccount, (token) =>
        replaceUtelWebhook({ apiBaseUrl: utelAccount.apiBaseUrl, token, webhookSecret: utelAccount.webhookSecret }),
      )
    } catch (error) {
      logger.warn({ err: error }, "[utel] failed to remove webhook on disconnect")
    }
  }

  // Mark disconnected in DB; uzilgan akkauntning token va paroli saqlanmaydi.
  await prisma.$transaction([
    prisma.utelAccount.update({
      where: { id: utelAccount.id },
      data: {
        status: "disconnected",
        webhookUrlConfigured: false,
        accessTokenEncrypted: null,
        passwordEncrypted: "",
        lastError: null,
      },
    }),
    prisma.channelAccount.update({
      where: { id: input.channelAccountId },
      // disconnectedAt: ataylab uzilgan kanal all-status'da "xato" bo'lib ko'rinmasin.
      data: { status: "disconnected", disconnectedAt: new Date(), accessTokenEncrypted: "" },
    }),
  ])

  return { success: true }
}

// ============================================
// TOKEN REFRESH (when token revoked externally)
// ============================================

/**
 * Utel so'rovini saqlangan token bilan bajaradi; token bekor qilingan bo'lsa (401)
 * bir marta qayta login qilib takrorlaydi.
 */
export async function withUtelToken<T>(
  account: { workspaceId: string; channelAccountId: string; accessTokenEncrypted: string | null },
  request: (token: string) => Promise<T>,
): Promise<T> {
  try {
    return await request(decryptAccessToken(account.accessTokenEncrypted))
  } catch (error) {
    if (!(error instanceof UtelApiError && error.statusCode === 401)) throw error
    const refreshed = await refreshUtelToken(account)
    // Keyingi so'rovlar (sahifalar) ham yangi token bilan ketsin.
    account.accessTokenEncrypted = refreshed.accessTokenEncrypted
    return request(decryptAccessToken(account.accessTokenEncrypted))
  }
}

async function refreshUtelToken(input: {
  workspaceId: string
  channelAccountId: string
}): Promise<{ accessTokenEncrypted: string }> {
  const utelAccount = await prisma.utelAccount.findFirst({
    where: { workspaceId: input.workspaceId, channelAccountId: input.channelAccountId },
  })
  if (!utelAccount) throw new Error("Utel akkaunt topilmadi")
  // Uzilganda parol o'chiriladi, shuning uchun qayta login qilib bo'lmaydi.
  if (!utelAccount.passwordEncrypted) throw new Error("Utel uzilgan. Avval qaytadan ulang.")

  try {
    const password = decryptSecret(utelAccount.passwordEncrypted)
    const { accessToken } = await utelLogin({
      apiBaseUrl: utelAccount.apiBaseUrl,
      email: utelAccount.email,
      password,
    })
    const accessTokenEncrypted = encryptSecret(accessToken)
    await prisma.utelAccount.update({
      where: { id: utelAccount.id },
      data: { accessTokenEncrypted, tokenObtainedAt: new Date(), status: "connected", lastError: null },
    })
    return { accessTokenEncrypted }
  } catch (error) {
    const rejected = isRejectedUtelLogin(error)
    const message = rejected
      ? "Utel login yoki parolni qabul qilmadi. Akkauntni qayta ulang."
      : errorMessage(error)
    await prisma.utelAccount.update({
      where: { id: utelAccount.id },
      data: { ...(rejected ? { status: "error" } : {}), lastError: message },
    })
    throw new Error(message)
  }
}

// ============================================
// RETRY WEBHOOK CONFIGURATION
// Account allaqachon ulangan, lekin Utel'da webhook sozlanmagan bo'lsa qayta urinish
// ============================================

export async function reconfigureUtelWebhook(input: {
  workspaceId: string
  channelAccountId?: string
}): Promise<{ success: boolean; webhookUrl?: string; error?: string }> {
  const utelAccount = await prisma.utelAccount.findFirst({
    where: {
      workspaceId: input.workspaceId,
      ...(input.channelAccountId ? { channelAccountId: input.channelAccountId } : {}),
    },
    include: { channelAccount: { select: { status: true } } },
  })
  if (!utelAccount) {
    return { success: false, error: "Utel akkaunt topilmadi" }
  }
  // Uzilgan kanalga kelgan webhook'lar o'tkazib yuboriladi, shuning uchun faqat qayta ulash yordam beradi.
  if (utelAccount.status === "disconnected" || utelAccount.channelAccount.status === "disconnected") {
    return { success: false, error: "Utel uzilgan. Avval qaytadan ulang." }
  }
  if (!utelAccount.accessTokenEncrypted) {
    return { success: false, error: "Access token yo'q. Qaytadan ulang." }
  }

  let webhookUrl: string
  try {
    webhookUrl = buildPublicWebhookUrl(utelAccount.webhookSecret)
  } catch (error) {
    return { success: false, error: errorMessage(error) }
  }

  const storedEvents = configuredEventsFromDb(utelAccount.configuredEvents)
  const events = storedEvents.length > 0 ? storedEvents : DEFAULT_WEBHOOK_EVENTS
  const ourWebhook = buildWebhookConfig({ url: webhookUrl, events })

  try {
    await withUtelToken(utelAccount, (token) =>
      replaceUtelWebhook({
        apiBaseUrl: utelAccount.apiBaseUrl,
        token,
        webhookSecret: utelAccount.webhookSecret,
        webhook: ourWebhook,
      }),
    )

    await prisma.utelAccount.update({
      where: { id: utelAccount.id },
      data: {
        webhookUrlConfigured: true,
        lastSyncAt: new Date(),
        lastError: null,
        status: "connected",
      },
    })

    return { success: true, webhookUrl }
  } catch (error) {
    const msg = errorMessage(error)
    await prisma.utelAccount.update({
      where: { id: utelAccount.id },
      data: { lastError: msg },
    })
    return { success: false, error: msg }
  }
}

// ============================================
// EXTENSION MAPPING
// ============================================

export async function syncUtelExtensions(input: { workspaceId: string }) {
  const utelAccount = await readUtelAccount(input.workspaceId)
  if (!utelAccount) {
    return { success: false, error: "Utel akkaunt ulanmagan" }
  }

  let users: UtelPsUserResource[]
  try {
    users = await withUtelToken(utelAccount, (token) =>
      utelListPsUsers({ apiBaseUrl: utelAccount.apiBaseUrl, token }),
    )
  } catch (error) {
    const message = errorMessage(error)
    logger.error({ err: error, workspaceId: input.workspaceId }, "[utel] failed to sync extensions")
    await prisma.utelAccount.update({ where: { id: utelAccount.id }, data: { lastError: message } })
    return { success: false, error: `Extensionlarni yangilab bo'lmadi: ${message}` }
  }

  const extensions: string[] = []
  for (const user of users) {
    const extension = extensionFromPsUser(user)
    if (!extension) continue
    extensions.push(extension)
    const sipPassword = psUserSipPassword(user)
    await prisma.utelExtensionMapping.upsert({
      where: {
        workspaceId_utelAccountId_extension: {
          workspaceId: input.workspaceId,
          utelAccountId: utelAccount.id,
          extension,
        },
      },
      create: {
        workspaceId: input.workspaceId,
        utelAccountId: utelAccount.id,
        extension,
        title: psUserTitle(user),
        reachable: user.reachable ?? user.active ?? null,
        sipUsername: psUserSipUsername(user),
        sipPasswordEncrypted: sipPassword ? encryptSecret(sipPassword) : null,
        sipState: psUserState(user),
        softphoneEnabled: false,
        syncedAt: new Date(),
      },
      update: {
        title: psUserTitle(user),
        reachable: user.reachable ?? user.active ?? null,
        sipUsername: psUserSipUsername(user),
        ...(sipPassword ? { sipPasswordEncrypted: encryptSecret(sipPassword) } : {}),
        sipState: psUserState(user),
        syncedAt: new Date(),
      },
    })
  }

  // Utel'da o'chirilgan extension operator va softphone'da qolmasin. Bo'sh ro'yxat shubhali — hech narsa o'chirilmaydi.
  if (extensions.length > 0) {
    await prisma.utelExtensionMapping.deleteMany({
      where: { workspaceId: input.workspaceId, utelAccountId: utelAccount.id, extension: { notIn: extensions } },
    })
  }

  await prisma.utelAccount.update({
    where: { id: utelAccount.id },
    data: { lastSyncAt: new Date(), lastError: null },
  })

  return { success: true, synced: extensions.length }
}

export async function listUtelExtensions(input: { workspaceId: string }) {
  const [workspace, utelAccount, members] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: input.workspaceId },
      select: { leadDistributionRoleName: true },
    }),
    prisma.utelAccount.findFirst({
      where: { workspaceId: input.workspaceId },
      include: {
        extensionMappings: {
          orderBy: { extension: "asc" },
          include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
        },
      },
    }),
    prisma.workspaceMember.findMany({
      where: { workspaceId: input.workspaceId },
      include: {
        customRole: { select: { name: true } },
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
  ])
  const operatorMembers = members.filter((member) => isUtelOperatorMember(member, workspace))

  return {
    utelAccountId: utelAccount?.id ?? null,
    mappings: (utelAccount?.extensionMappings ?? []).map((mapping) => ({
      id: mapping.id,
      extension: mapping.extension,
      title: mapping.title,
      reachable: mapping.reachable,
      sipUsername: mapping.sipUsername,
      sipState: mapping.sipState,
      softphoneEnabled: mapping.softphoneEnabled,
      hasSipPassword: Boolean(mapping.sipPasswordEncrypted),
      userId: mapping.userId,
      user: mapping.user,
    })),
    users: operatorMembers.map((member) => member.user),
  }
}

export async function updateUtelExtensionMapping(input: {
  workspaceId: string
  mappingId: string
  userId?: string | null
  softphoneEnabled?: boolean
}) {
  const mapping = await prisma.utelExtensionMapping.findFirst({
    where: { id: input.mappingId, workspaceId: input.workspaceId },
    select: {
      id: true,
      utelAccountId: true,
      userId: true,
      sipUsername: true,
      sipPasswordEncrypted: true,
    },
  })
  if (!mapping) {
    return { success: false, error: "Extension mapping topilmadi" }
  }

  const hasUserIdPatch = input.userId !== undefined
  const nextUserId = hasUserIdPatch ? input.userId ?? null : mapping.userId

  if ((hasUserIdPatch || input.softphoneEnabled === true) && nextUserId) {
    const [workspace, member] = await Promise.all([
      prisma.workspace.findUnique({
        where: { id: input.workspaceId },
        select: { leadDistributionRoleName: true },
      }),
      prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: input.workspaceId,
            userId: nextUserId,
          },
        },
        select: {
          id: true,
          role: true,
          customRole: { select: { name: true } },
        },
      }),
    ])
    if (!member) {
      return { success: false, error: "Tanlangan xodim workspace a'zosi emas" }
    }
    if (!isUtelOperatorMember(member, workspace)) {
      return { success: false, error: "Extension faqat call center operator rolidagi xodimga biriktiriladi" }
    }
  }

  if (input.softphoneEnabled === true && !nextUserId) {
    return { success: false, error: "Softphone yoqish uchun extensionni xodimga biriktiring" }
  }
  if (input.softphoneEnabled === true && (!mapping.sipUsername || !mapping.sipPasswordEncrypted)) {
    return { success: false, error: "Bu extension uchun SIP login yoki parol topilmadi. Extensionlarni qayta sync qiling." }
  }

  if (hasUserIdPatch && nextUserId) {
    await prisma.utelExtensionMapping.updateMany({
      where: {
        workspaceId: input.workspaceId,
        utelAccountId: mapping.utelAccountId,
        userId: nextUserId,
        id: { not: input.mappingId },
      },
      data: {
        userId: null,
        softphoneEnabled: false,
      },
    })
  }

  await prisma.utelExtensionMapping.update({
    where: { id: input.mappingId },
    data: {
      ...(hasUserIdPatch ? { userId: nextUserId } : {}),
      ...(hasUserIdPatch && !nextUserId
        ? { softphoneEnabled: false }
        : typeof input.softphoneEnabled === "boolean"
          ? { softphoneEnabled: input.softphoneEnabled }
          : {}),
    },
  })
  return { success: true }
}

// ============================================
// CALL HISTORY SYNC
// ============================================

export async function syncUtelCallHistory(input: {
  workspaceId: string
  from?: string
  to?: string
  pagesLimit?: number
}) {
  const utelAccount = await readUtelAccount(input.workspaceId)
  if (!utelAccount) {
    return { success: false, error: "Utel akkaunt ulanmagan" }
  }

  const pagesLimit = Math.max(1, Math.min(input.pagesLimit ?? 10, 100))
  let page = 1
  let processed = 0
  let skipped = 0
  let hasMore = false

  while (page <= pagesLimit) {
    const filters: UtelCallHistoryFilters = {
      page,
      per_page: 300,
      sort: "-id",
      "filter[from]": input.from,
      "filter[to]": input.to,
    }
    let response: UtelCallHistoryResponse
    try {
      response = await withUtelToken(utelAccount, (token) =>
        utelGetCallHistory({ apiBaseUrl: utelAccount.apiBaseUrl, token, filters }),
      )
    } catch (error) {
      const message = errorMessage(error)
      logger.error({ err: error, workspaceId: input.workspaceId, page, processed }, "[utel] call history sync failed")
      void invalidateConversationsCache(input.workspaceId)
      await prisma.utelAccount.update({ where: { id: utelAccount.id }, data: { lastError: message } })
      return { success: false, error: `Qo'ng'iroqlar tarixini yuklab bo'lmadi: ${message}` }
    }

    for (const record of response.data) {
      const normalized = normalizeUtelCallHistoryRecord({
        domain: utelAccount.domain,
        record,
      })
      if (!normalized.callId) {
        skipped += 1
        continue
      }

      await persistUtelCallProjection({
        account: {
          workspaceId: input.workspaceId,
          channelAccountId: utelAccount.channelAccountId,
          defaultOwnerUserId: utelAccount.defaultOwnerUserId,
          defaultExtension: utelAccount.defaultExtension,
        },
        normalized,
        raw: toInputJson({ source: "call-history", record }),
        historical: true,
      })
      processed += 1
    }

    hasMore = page < response.meta.last_page && response.data.length > 0
    if (!hasMore) break
    page += 1
  }

  void invalidateConversationsCache(input.workspaceId)
  await prisma.utelAccount.update({
    where: { id: utelAccount.id },
    data: {
      lastSyncAt: new Date(),
      callHistorySyncedAt: new Date(),
      lastError: null,
    },
  })

  return { success: true, processed, skipped, pages: Math.min(page, pagesLimit), hasMore }
}

// ============================================
// GET status
// ============================================

export async function getUtelAccountStatus(input: { workspaceId: string }) {
  const utel = await prisma.utelAccount.findFirst({
    where: { workspaceId: input.workspaceId },
    include: {
      channelAccount: { select: { id: true, name: true, status: true, createdAt: true } },
      extensionMappings: {
        orderBy: { extension: "asc" },
        include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
      },
    },
  })
  if (!utel) return null
  return {
    id: utel.id,
    channelAccountId: utel.channelAccountId,
    subdomain: utel.subdomain,
    domain: utel.domain,
    apiBaseUrl: utel.apiBaseUrl,
    email: utel.email,
    status: utel.channelAccount.status === "disconnected" ? "disconnected" : utel.status,
    webhookUrlConfigured: utel.webhookUrlConfigured,
    configuredEvents: utel.configuredEvents,
    defaultExtension: utel.defaultExtension,
    defaultOwnerUserId: utel.defaultOwnerUserId,
    lastSyncAt: utel.lastSyncAt,
    callHistorySyncedAt: utel.callHistorySyncedAt,
    lastError: utel.lastError,
    tokenObtainedAt: utel.tokenObtainedAt,
    createdAt: utel.createdAt,
    channel: utel.channelAccount,
    extensionMappings: utel.extensionMappings.map((mapping) => ({
      id: mapping.id,
      extension: mapping.extension,
      title: mapping.title,
      reachable: mapping.reachable,
      sipUsername: mapping.sipUsername,
      sipState: mapping.sipState,
      softphoneEnabled: mapping.softphoneEnabled,
      hasSipPassword: Boolean(mapping.sipPasswordEncrypted),
      userId: mapping.userId,
      user: mapping.user,
    })),
    availableEvents: UTEL_WEBHOOK_CONFIG_EVENTS,
  }
}
