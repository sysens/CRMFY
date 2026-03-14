import type { Provider as ChannelProvider } from "@/lib/shared/prisma-enums"

import { prisma } from "./db"

interface ResolveUniqueConnectedAccountParams {
  provider: ChannelProvider
  externalIds: string[]
}

interface ChannelAccountRecord {
  id: string
  workspaceId: string
  userId: string | null
  provider: ChannelProvider
  name: string
  externalId: string | null
  accessTokenEncrypted: string
  status: string
  credentials: unknown
  createdAt: Date
}

export interface ConnectedAccountResolution {
  account: ChannelAccountRecord | null
  matchCount: number
  workspaceCount: number
  duplicateInWorkspace: boolean
}

function normalizeExternalIds(externalIds: string[]): string[] {
  return Array.from(
    new Set(
      externalIds
        .map((externalId) => externalId.trim())
        .filter((externalId) => externalId.length > 0)
    )
  )
}

export async function resolveConnectedAccountResolution(
  params: ResolveUniqueConnectedAccountParams
): Promise<ConnectedAccountResolution> {
  const externalIds = normalizeExternalIds(params.externalIds)

  if (externalIds.length === 0) {
    return {
      account: null,
      matchCount: 0,
      workspaceCount: 0,
      duplicateInWorkspace: false,
    }
  }

  const accounts = (await prisma.channelAccount.findMany({
    where: {
      provider: params.provider,
      status: { in: ["connected", "active"] },
      externalId: { in: externalIds },
    },
    orderBy: { createdAt: "desc" },
  })) as ChannelAccountRecord[]

  if (accounts.length === 0) {
    return {
      account: null,
      matchCount: 0,
      workspaceCount: 0,
      duplicateInWorkspace: false,
    }
  }

  const workspaceIds = Array.from(new Set(accounts.map((account) => account.workspaceId)))
  if (workspaceIds.length > 1) {
    return {
      account: null,
      matchCount: accounts.length,
      workspaceCount: workspaceIds.length,
      duplicateInWorkspace: false,
    }
  }

  return {
    account: accounts.length === 1 ? (accounts[0] ?? null) : null,
    matchCount: accounts.length,
    workspaceCount: workspaceIds.length,
    duplicateInWorkspace: accounts.length > 1,
  }
}

export async function resolveUniqueConnectedAccount(
  params: ResolveUniqueConnectedAccountParams
): Promise<ChannelAccountRecord | null> {
  const resolution = await resolveConnectedAccountResolution(params)
  return resolution.account
}
