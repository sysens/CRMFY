import type { JsonValue } from "@prisma/client/runtime/client"

import { prisma } from "@/lib/server/db"
import { resolveLivePresence } from "@/lib/server/services/presence/presence.types"
import { Provider } from "@/lib/shared/prisma-enums"

export type MonitoredProvider = "telegram" | "whatsapp" | "tiktok" | "facebook" | "instagram"

interface ProviderButtonDescriptor {
  code: string
  provider: MonitoredProvider
  label: string
}

interface UserSummary {
  id: string
  name: string | null
  email: string
}

interface MemberSummary {
  user: UserSummary
  linkedAt: Date
  roleLabel: string | null
  presenceStatus: string
  source: "owner" | "member"
}

interface AccountSummary {
  id: string
  workspaceId: string
  workspaceName: string
  name: string
  status: string
  createdAt: Date
  provider: MonitoredProvider
  owner: UserSummary | null
  members: MemberSummary[]
  externalId: string | null
  extraLines: string[]
}

interface ProviderWorkspaceOverview {
  workspaceId: string
  workspaceName: string
  totalAccounts: number
  connectedAccounts: number
  disconnectedAccounts: number
}

const PROVIDER_BUTTONS: readonly ProviderButtonDescriptor[] = [
  { code: "tg", provider: "telegram", label: "Telegram" },
  { code: "wa", provider: "whatsapp", label: "WhatsApp" },
  { code: "tt", provider: "tiktok", label: "TikTok" },
  { code: "fb", provider: "facebook", label: "Facebook" },
  { code: "ig", provider: "instagram", label: "Instagram" },
]

function isJsonRecord(value: JsonValue | null | undefined): value is Record<string, JsonValue> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function readCredentialText(credentials: JsonValue | null | undefined, key: string): string | null {
  if (!isJsonRecord(credentials)) return null
  const value = credentials[key]
  return typeof value === "string" && value.trim().length > 0 ? value : null
}

function mapProviderToPrisma(provider: MonitoredProvider): Provider {
  return Provider[provider]
}

function statusLabel(status: string): string {
  switch (status) {
    case "active":
    case "connected":
      return "ulangan"
    case "connecting":
    case "pending_code":
    case "pending_2fa":
    case "qr_ready":
      return "jarayonda"
    case "disconnected":
      return "uzilgan"
    case "error":
      return "xato"
    default:
      return status
  }
}

function isConnectedStatus(status: string): boolean {
  return status === "active" || status === "connected"
}

function buildExtraLines(account: {
  provider: Provider
  externalId: string | null
  credentials: JsonValue | null
  telegramSession: {
    status: string
    phone: string
    connectedUsername: string | null
    connectedFirstName: string | null
  } | null
  whatsappSession: {
    status: string
    phoneNumber: string | null
    connectedJid: string | null
    connectedName: string | null
  } | null
}): string[] {
  if (account.provider === Provider.telegram) {
    return [
      `Sessiya: ${statusLabel(account.telegramSession?.status ?? "disconnected")}`,
      `Telefon: ${account.telegramSession?.phone ?? "yo'q"}`,
      `Username: ${account.telegramSession?.connectedUsername ?? "yo'q"}`,
      `Ism: ${account.telegramSession?.connectedFirstName ?? "yo'q"}`,
    ]
  }

  if (account.provider === Provider.whatsapp && account.whatsappSession) {
    return [
      `Sessiya: ${statusLabel(account.whatsappSession.status)}`,
      `Telefon: ${account.whatsappSession.phoneNumber ?? "yo'q"}`,
      `JID: ${account.whatsappSession.connectedJid ?? "yo'q"}`,
      `Ko'rinadigan ism: ${account.whatsappSession.connectedName ?? "yo'q"}`,
    ]
  }

  if (account.provider === Provider.whatsapp) {
    return [
      `Turi: ${readCredentialText(account.credentials, "integrationType") ?? "cloud_api"}`,
      `Telefon: ${readCredentialText(account.credentials, "phoneNumber") ?? "yo'q"}`,
      `External ID: ${account.externalId ?? "yo'q"}`,
    ]
  }

  if (account.provider === Provider.instagram) {
    return [
      `Username: ${readCredentialText(account.credentials, "username") ?? "yo'q"}`,
      `Instagram ID: ${account.externalId ?? "yo'q"}`,
    ]
  }

  if (account.provider === Provider.facebook) {
    return [
      `Page: ${readCredentialText(account.credentials, "pageName") ?? "yo'q"}`,
      `Page ID: ${account.externalId ?? "yo'q"}`,
    ]
  }

  if (account.provider === Provider.tiktok) {
    return [`Open ID: ${account.externalId ?? "yo'q"}`]
  }

  return []
}

export function getMonitoringProviderButtons(): readonly ProviderButtonDescriptor[] {
  return PROVIDER_BUTTONS
}

export function providerFromCode(code: string): MonitoredProvider | null {
  const descriptor = PROVIDER_BUTTONS.find((item) => item.code === code)
  return descriptor?.provider ?? null
}

export function providerCode(provider: MonitoredProvider): string {
  return PROVIDER_BUTTONS.find((item) => item.provider === provider)?.code ?? provider
}

export function providerLabel(provider: MonitoredProvider): string {
  return PROVIDER_BUTTONS.find((item) => item.provider === provider)?.label ?? provider
}

export function formatProviderStatus(status: string): string {
  return statusLabel(status)
}

export function formatPresenceStatus(status: string): string {
  switch (status) {
    case "ONLINE":
      return "liniyada"
    case "AWAY":
      return "liniyada emas"
    case "OFFLINE":
      return "offline"
    default:
      return status.toLowerCase()
  }
}

async function loadAccountSummaries(provider: MonitoredProvider): Promise<AccountSummary[]> {
  const accounts = await prisma.channelAccount.findMany({
    where: {
      provider: mapProviderToPrisma(provider),
    },
    orderBy: [
      { workspace: { name: "asc" } },
      { createdAt: "desc" },
    ],
    select: {
      id: true,
      workspaceId: true,
      name: true,
      status: true,
      createdAt: true,
      externalId: true,
      provider: true,
      credentials: true,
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
      members: {
        orderBy: {
          createdAt: "asc",
        },
        select: {
          userId: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
      telegramSession: {
        select: {
          status: true,
          phone: true,
          connectedUsername: true,
          connectedFirstName: true,
        },
      },
      whatsappSession: {
        select: {
          status: true,
          phoneNumber: true,
          connectedJid: true,
          connectedName: true,
        },
      },
    },
  })

  const accountKeys = new Map<string, { workspaceId: string; userId: string }>()
  for (const account of accounts) {
    if (account.user) {
      accountKeys.set(`${account.workspaceId}:${account.user.id}`, {
        workspaceId: account.workspaceId,
        userId: account.user.id,
      })
    }

    for (const member of account.members) {
      accountKeys.set(`${account.workspaceId}:${member.user.id}`, {
        workspaceId: account.workspaceId,
        userId: member.user.id,
      })
    }
  }

  const membershipWhere = Array.from(accountKeys.values()).map((item) => ({
    workspaceId: item.workspaceId,
    userId: item.userId,
  }))

  const [memberships, presences] = await Promise.all([
    membershipWhere.length === 0
      ? Promise.resolve([])
      : prisma.workspaceMember.findMany({
          where: {
            OR: membershipWhere,
          },
          select: {
            workspaceId: true,
            userId: true,
            role: true,
            customRole: {
              select: {
                name: true,
              },
            },
          },
        }),
    membershipWhere.length === 0
      ? Promise.resolve([])
      : prisma.employeePresence.findMany({
          where: {
            OR: membershipWhere,
          },
          select: {
            workspaceId: true,
            userId: true,
            status: true,
            updatedAt: true,
          },
        }),
  ])

  const membershipMap = new Map<string, string | null>()
  for (const membership of memberships) {
    membershipMap.set(
      `${membership.workspaceId}:${membership.userId}`,
      membership.customRole?.name?.trim() || membership.role
    )
  }

  const presenceMap = new Map<string, string>()
  const now = new Date()
  for (const presence of presences) {
    presenceMap.set(`${presence.workspaceId}:${presence.userId}`, resolveLivePresence(presence, now).status)
  }

  return accounts.map((account) => {
    const memberMap = new Map<string, MemberSummary>()
    const ownerKey = account.user ? `${account.workspaceId}:${account.user.id}` : null

    if (account.user && ownerKey) {
      memberMap.set(ownerKey, {
        user: account.user,
        linkedAt: account.createdAt,
        roleLabel: membershipMap.get(ownerKey) ?? null,
        presenceStatus: presenceMap.get(ownerKey) ?? "OFFLINE",
        source: "owner",
      })
    }

    for (const member of account.members) {
      const key = `${account.workspaceId}:${member.user.id}`
      memberMap.set(key, {
        user: member.user,
        linkedAt: member.createdAt,
        roleLabel: membershipMap.get(key) ?? null,
        presenceStatus: presenceMap.get(key) ?? "OFFLINE",
        source: ownerKey === key ? "owner" : "member",
      })
    }

    return {
      id: account.id,
      workspaceId: account.workspaceId,
      workspaceName: account.workspace.name,
      name: account.name,
      status: account.status,
      createdAt: account.createdAt,
      provider,
      owner: account.user,
      members: Array.from(memberMap.values()),
      externalId: account.externalId,
      extraLines: buildExtraLines(account),
    }
  })
}

export async function getProviderWorkspaceOverviews(
  provider: MonitoredProvider
): Promise<ProviderWorkspaceOverview[]> {
  const accounts = await loadAccountSummaries(provider)
  const map = new Map<string, ProviderWorkspaceOverview>()

  for (const account of accounts) {
    const existing = map.get(account.workspaceId) ?? {
      workspaceId: account.workspaceId,
      workspaceName: account.workspaceName,
      totalAccounts: 0,
      connectedAccounts: 0,
      disconnectedAccounts: 0,
    }

    existing.totalAccounts += 1
    if (isConnectedStatus(account.status)) {
      existing.connectedAccounts += 1
    } else {
      existing.disconnectedAccounts += 1
    }

    map.set(account.workspaceId, existing)
  }

  return Array.from(map.values()).sort((left, right) => left.workspaceName.localeCompare(right.workspaceName))
}

export async function getWorkspaceProviderAccounts(
  provider: MonitoredProvider,
  workspaceId: string
): Promise<AccountSummary[]> {
  const accounts = await loadAccountSummaries(provider)
  return accounts.filter((account) => account.workspaceId === workspaceId)
}
