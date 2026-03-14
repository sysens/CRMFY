import { NextRequest, NextResponse } from "next/server"
import { Provider } from "@/lib/shared/prisma-enums"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { activateTelegramClient, getMe } from "@/lib/server/telegram-client"

type FailedAccount = {
  id: string
  name: string
  provider: string
  status: string
}

type ChannelAccountStatusRow = {
  id: string
  name: string
  provider: Provider
  status: string
}

async function resolveFailedAccount(
  account: ChannelAccountStatusRow
): Promise<FailedAccount | null> {
  if (!(account.status === "error" || account.status === "disconnected")) {
    return null
  }

  if (account.provider === Provider.telegram) {
    try {
      await activateTelegramClient(account.id)
      const me = await getMe(account.id)

      if (me) {
        await prisma.channelAccount.update({
          where: { id: account.id },
          data: {
            status: "active",
            externalId: me.id?.toString() || undefined,
            name: me.firstName || me.username || account.name,
          },
        })

        await prisma.telegramSession.updateMany({
          where: { channelAccountId: account.id },
          data: {
            status: "connected",
            connectedUserId: me.id?.toString() || null,
            connectedUsername: me.username || null,
            connectedFirstName: me.firstName || null,
            lastSyncAt: new Date(),
          },
        })

        return null
      }
    } catch {
      // Real getMe/activation failure bo'lsa failed listda qoldiramiz.
    }
  }

  return {
    id: account.id,
    name: account.name,
    provider: account.provider.toLowerCase(),
    status: account.status,
  }
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const accounts = (await prisma.channelAccount.findMany({
    where: {
      workspaceId: auth.workspace.id,
    },
    select: {
      id: true,
      name: true,
      provider: true,
      status: true,
    },
  })) as ChannelAccountStatusRow[]

  const resolvedFailedAccounts = await Promise.all(
    accounts.map((account: ChannelAccountStatusRow) => resolveFailedAccount(account))
  )
  const failedAccounts = resolvedFailedAccounts.filter(
    (account): account is FailedAccount => account !== null
  )

  return NextResponse.json({
    failed: failedAccounts,
    total: accounts.length,
  })
}
