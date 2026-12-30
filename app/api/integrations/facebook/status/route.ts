import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { Provider } from "@/lib/shared/prisma-enums"
import { hasRole } from "@/lib/server/tenant"
import { Role } from "@/lib/shared/workspace-role"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { softDisconnectChannelAccount } from "../../_lib/channel-account-lifecycle"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const workspaceId = auth.workspace.id
  const userId = auth.session.userId

  const account = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      userId,
      provider: Provider.facebook,
      status: { not: "disconnected" },
    },
    orderBy: { createdAt: "desc" },
  })

  if (!account) {
    return NextResponse.json({ account: null }, { status: 200 })
  }

  const credentials = account.credentials as { pageId?: string; pageName?: string } | null

  return NextResponse.json({
    account: {
      id: account.id,
      name: account.name,
      status: account.status,
      externalId: account.externalId,
      pageName: credentials?.pageName,
      createdAt: account.createdAt.toISOString(),
    },
  })
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!hasRole(auth, Role.admin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id
  const userId = auth.session.userId

  const account = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      userId,
      provider: Provider.facebook,
      status: { not: "disconnected" },
    },
  })

  if (!account) {
    return NextResponse.json({ error: "Account not found" }, { status: 404 })
  }

  // Soft disconnect: keep the row so conversations/messages survive; tokens are wiped.
  await softDisconnectChannelAccount({ workspaceId, channelAccountId: account.id })

  void notifyIntegrationActivity({
    event: "disconnected",
    provider: "facebook",
    channelAccountId: account.id,
    workspaceId,
    actorUserId: userId,
    status: "disconnected",
    reason: "facebook_disconnected",
  }).catch((error: unknown) => {
    logger.warn({ err: error, channelAccountId: account.id }, "[monitoring-bot] failed to report Facebook disconnect")
  })

  return NextResponse.json({ success: true })
}
