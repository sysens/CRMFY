import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { Provider } from "@/lib/shared/prisma-enums"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { isTikTokReconnectRequired } from "@/lib/server/tiktok-client"
import { softDisconnectChannelAccount } from "../../_lib/channel-account-lifecycle"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "view"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const accounts = await prisma.channelAccount.findMany({
    where: {
      workspaceId: auth.workspace.id,
      provider: Provider.tiktok,
      status: { not: "disconnected" },
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      id: true,
      name: true,
      status: true,
      externalId: true,
      createdAt: true,
      credentials: true,
    },
  })

  return NextResponse.json({
    // Ulash va uzish shu huquqni talab qiladi: karta usiz tugma ko'rsatmaydi
    canManage: await hasIntegrationSettingsAccessForAuth(auth, "edit"),
    accounts: accounts.map(({ credentials, ...account }) => ({
      ...account,
      status: isTikTokReconnectRequired({ status: account.status, credentials }) ? "error" : account.status,
    })),
    configured: {
      business: Boolean(process.env.TIKTOK_BUSINESS_APP_ID && process.env.TIKTOK_BUSINESS_APP_SECRET),
    },
  })
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const id = searchParams.get("id")

  if (!id) {
    return NextResponse.json({ error: "ID topilmadi" }, { status: 400 })
  }

  const account = await prisma.channelAccount.findFirst({
    where: {
      id,
      workspaceId: auth.workspace.id,
      provider: Provider.tiktok,
      status: { not: "disconnected" },
    },
    select: { id: true },
  })

  if (!account) {
    return NextResponse.json({ error: "TikTok akkaunt topilmadi" }, { status: 404 })
  }

  // Soft disconnect: keep the row so conversations/messages survive; tokens are wiped.
  await softDisconnectChannelAccount({ workspaceId: auth.workspace.id, channelAccountId: account.id })

  void notifyIntegrationActivity({
    event: "disconnected",
    provider: "tiktok",
    channelAccountId: id,
    workspaceId: auth.workspace.id,
    actorUserId: auth.user.id,
    status: "disconnected",
    reason: "tiktok_disconnected",
  }).catch((error: unknown) => {
    logger.warn({ err: error, channelAccountId: id }, "[monitoring-bot] failed to report TikTok disconnect")
  })

  return NextResponse.json({ ok: true })
}
