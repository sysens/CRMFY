import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import {
  readTelegramMonitoringBotConfig,
  type TelegramMonitoringBotConfig,
} from "./telegram-bot-config"
import { sendTelegramBotMessage } from "./telegram-bot-api"
import { resolveRuntimeLogContext } from "./runtime-context"

type AuthActivityEvent =
  | "login"
  | "logout"
  | "session_invalidated"

type IntegrationActivityEvent =
  | "connected"
  | "disconnected"
  | "member_unlinked"
  | "session_expired"

interface AuthActivityInput {
  event: AuthActivityEvent
  userId: string
  workspaceId: string | null
  sessionId?: string | null
  reason?: string | null
  ipAddress?: string | null
}

interface IntegrationActivityInput {
  event: IntegrationActivityEvent
  provider: string
  channelAccountId: string
  workspaceId: string
  actorUserId?: string | null
  reason?: string | null
  status?: string | null
}

interface UserSummary {
  id: string
  name: string | null
  email: string
}

interface WorkspaceSummary {
  id: string
  name: string
}

interface ChannelAccountSummary {
  id: string
  name: string
  provider: string
  status: string
  workspace: WorkspaceSummary
  user: UserSummary | null
}

const sentActivityAtBySignature = new Map<string, number>()
const ACTIVITY_DEDUPE_WINDOW_MS = 15_000

function shouldSendActivity(signature: string): boolean {
  const now = Date.now()
  const previous = sentActivityAtBySignature.get(signature) ?? 0
  if (now - previous < ACTIVITY_DEDUPE_WINDOW_MS) {
    return false
  }

  sentActivityAtBySignature.set(signature, now)
  return true
}

function resolveUserLabel(user: UserSummary | null): string {
  if (!user) return "Noma'lum foydalanuvchi"
  return user.name?.trim() ? `${user.name} (${user.email})` : user.email
}

function formatReason(reason: string | null | undefined): string {
  return reason?.trim() ? reason : "Ko'rsatilmagan"
}

async function sendMonitoringText(config: TelegramMonitoringBotConfig, text: string): Promise<void> {
  const results = await Promise.allSettled(
    config.authorizedChatIds.map((chatId) => sendTelegramBotMessage(config, chatId, text))
  )

  for (const result of results) {
    if (result.status === "rejected") {
      logger.warn({ err: result.reason }, "[monitoring-bot] failed to deliver activity message")
    }
  }
}

async function loadUserSummary(userId: string): Promise<UserSummary | null> {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
    },
  })
}

async function loadWorkspaceSummary(workspaceId: string | null): Promise<WorkspaceSummary | null> {
  if (!workspaceId) return null

  return prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: {
      id: true,
      name: true,
    },
  })
}

async function loadChannelAccountSummary(channelAccountId: string): Promise<ChannelAccountSummary | null> {
  return prisma.channelAccount.findUnique({
    where: { id: channelAccountId },
    select: {
      id: true,
      name: true,
      provider: true,
      status: true,
      workspace: {
        select: {
          id: true,
          name: true,
        },
      },
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  })
}

export async function notifyAuthActivity(input: AuthActivityInput): Promise<void> {
  const config = readTelegramMonitoringBotConfig()
  if (!config) return

  const user = await loadUserSummary(input.userId)
  const workspace = await loadWorkspaceSummary(input.workspaceId)
  const signature = [
    "auth",
    input.event,
    input.userId,
    input.workspaceId ?? "none",
    input.sessionId ?? "none",
    formatReason(input.reason),
  ].join(":")

  if (!shouldSendActivity(signature)) {
    return
  }

  const runtimeContext = resolveRuntimeLogContext()
  const text = [
    "[CRMFY AUTH]",
    `Vaqt: ${new Date().toISOString()}`,
    `Servis: ${runtimeContext.serviceName}`,
    `Manba: ${runtimeContext.runtimeOrigin} (${runtimeContext.hostHint})`,
    `Hodisa: ${input.event}`,
    `Workspace: ${workspace?.name ?? "Workspace yo'q"}${workspace ? ` (${workspace.id})` : ""}`,
    `Akkaunt: ${resolveUserLabel(user)}`,
    `User ID: ${input.userId}`,
    `Session ID: ${input.sessionId ?? "Noma'lum"}`,
    `IP: ${input.ipAddress?.trim() ? input.ipAddress : "Noma'lum"}`,
    `Sabab: ${formatReason(input.reason)}`,
  ].join("\n")

  await sendMonitoringText(config, text)
}

export async function notifyIntegrationActivity(input: IntegrationActivityInput): Promise<void> {
  const config = readTelegramMonitoringBotConfig()
  if (!config) return

  const [account, actorUser] = await Promise.all([
    loadChannelAccountSummary(input.channelAccountId),
    input.actorUserId ? loadUserSummary(input.actorUserId) : Promise.resolve(null),
  ])

  const workspaceName = account?.workspace.name ?? input.workspaceId
  const signature = [
    "integration",
    input.event,
    input.provider,
    input.channelAccountId,
    input.status ?? account?.status ?? "unknown",
    formatReason(input.reason),
  ].join(":")

  if (!shouldSendActivity(signature)) {
    return
  }

  const runtimeContext = resolveRuntimeLogContext()
  const text = [
    "[CRMFY INTEGRATION]",
    `Vaqt: ${new Date().toISOString()}`,
    `Servis: ${runtimeContext.serviceName}`,
    `Manba: ${runtimeContext.runtimeOrigin} (${runtimeContext.hostHint})`,
    `Provider: ${input.provider}`,
    `Hodisa: ${input.event}`,
    `Workspace: ${workspaceName} (${input.workspaceId})`,
    `Akkaunt: ${account?.name ?? input.channelAccountId}`,
    `Akkaunt ID: ${input.channelAccountId}`,
    `Status: ${input.status ?? account?.status ?? "Noma'lum"}`,
    `Ega: ${resolveUserLabel(account?.user ?? null)}`,
    `Amal qilgan: ${resolveUserLabel(actorUser)}`,
    `Sabab: ${formatReason(input.reason)}`,
  ].join("\n")

  await sendMonitoringText(config, text)
}
