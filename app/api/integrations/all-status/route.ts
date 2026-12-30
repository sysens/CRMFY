import { NextRequest, NextResponse } from "next/server"
import { Provider } from "@/lib/shared/prisma-enums"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"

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
  utelAccount: { status: string } | null
}

async function resolveFailedAccount(
  account: ChannelAccountStatusRow
): Promise<FailedAccount | null> {
  // Utel login'ni rad etganda kanalning o'zi "connected" qoladi: aks holda webhook qo'ng'iroqlarni tashlab yuborardi.
  const status = account.utelAccount?.status === "error" ? "error" : account.status
  if (!(status === "error" || status === "disconnected")) {
    return null
  }

  return {
    id: account.id,
    name: account.name,
    provider: account.provider.toLowerCase(),
    status,
  }
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  // Ogohlantirish faqat tuzata oladigan odamga boradi: integratsiya boshqaruvchisi yoki akkauntning o'z egasi.
  const canManage = await hasIntegrationSettingsAccessForAuth(auth, "edit")
  const userId = auth.user.id

  const accounts = (await prisma.channelAccount.findMany({
    where: {
      workspaceId: auth.workspace.id,
      // Integrations the user intentionally disconnected are not failures.
      disconnectedAt: null,
      ...(canManage ? {} : { OR: [{ userId }, { members: { some: { userId } } }] }),
    },
    select: {
      id: true,
      name: true,
      provider: true,
      status: true,
      utelAccount: { select: { status: true } },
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
