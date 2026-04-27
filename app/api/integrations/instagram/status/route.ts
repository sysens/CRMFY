import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { Provider } from "@/lib/shared/prisma-enums"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"

export async function GET(req: NextRequest) {
  try {
    const auth = await getAuth(req)
    if (!auth || !auth.workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "view"))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const account = await prisma.channelAccount.findFirst({
      where: {
        workspaceId: auth.workspace.id,
        userId: auth.session.userId,
        provider: Provider.instagram,
      },
      orderBy: { createdAt: "desc" },
    })

    if (!account) {
      return NextResponse.json({ account: null }, { status: 200 })
    }

    const creds = account.credentials as { username?: string; instagramAccountId?: string; pageId?: string } | null

    return NextResponse.json({
      account: {
        id: account.id,
        name: account.name,
        status: account.status,
        externalId: account.externalId,
        username: creds?.username,
        createdAt: account.createdAt.toISOString(),
      },
    })
  } catch (err) {
    logger.error({ err }, "Instagram status error")
    return NextResponse.json({ error: "Serverda xatolik" }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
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

    const account = await prisma.channelAccount.findFirst({
      where: {
        workspaceId: auth.workspace.id,
        userId: auth.session.userId,
        provider: Provider.instagram,
      },
    })

    if (!account) {
      return NextResponse.json({ error: "Instagram akkaunt topilmadi" }, { status: 404 })
    }

    await prisma.channelAccount.delete({
      where: { id: account.id },
    })

    void notifyIntegrationActivity({
      event: "disconnected",
      provider: "instagram",
      channelAccountId: account.id,
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      status: "disconnected",
      reason: "instagram_disconnected",
    }).catch((error: unknown) => {
      logger.warn({ err: error, channelAccountId: account.id }, "[monitoring-bot] failed to report Instagram disconnect")
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    logger.error({ err }, "Instagram disconnect error")
    return NextResponse.json({ error: "Serverda xatolik" }, { status: 500 })
  }
}
