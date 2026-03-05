import { Provider, type ChannelAccount } from "@prisma/client"

import { prisma } from "./db"

interface ResolveUniqueConnectedAccountParams {
  provider: Provider
  externalIds: string[]
}

export async function resolveUniqueConnectedAccount(
  params: ResolveUniqueConnectedAccountParams
): Promise<ChannelAccount | null> {
  const externalIds = Array.from(
    new Set(
      params.externalIds
        .map((externalId) => externalId.trim())
        .filter((externalId) => externalId.length > 0)
    )
  )

  if (externalIds.length === 0) {
    return null
  }

  const accounts = await prisma.channelAccount.findMany({
    where: {
      provider: params.provider,
      status: { in: ["connected", "active"] },
      externalId: { in: externalIds },
    },
    orderBy: { createdAt: "desc" },
  })

  if (accounts.length !== 1) {
    return null
  }

  return accounts[0]
}
