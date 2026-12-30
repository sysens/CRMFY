import { NextRequest, NextResponse } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { prisma } from "@/lib/server/db"
import { getWebformSettingsPermissions } from "@/lib/server/webforms/admin"
import {
  decryptWebformWebhookSecret,
  encryptWebformWebhookSecret,
  generateWebformWebhookSecret,
} from "@/lib/server/webforms/webhook-auth"

type RouteParams = { id: string }

const NO_STORE_HEADERS = { "Cache-Control": "no-store" }

/** Ochiq webhook secret'ni ko'rsatadi — faqat settings:edit. */
export const GET = withAuth<RouteParams>(
  async (req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
    const permissions = await getWebformSettingsPermissions(auth)
    if (!permissions.canEdit) {
      return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
    }

    const webform = await prisma.webform.findFirst({
      where: { id: params.id, workspaceId: auth.workspace.id, deletedAt: null },
      select: { id: true, webhookSecret: true },
    })
    if (!webform) {
      return NextResponse.json({ error: "Veb-forma topilmadi" }, { status: 404 })
    }

    const webhookSecret = decryptWebformWebhookSecret(webform.webhookSecret)

    if (webhookSecret) {
      await recordAuditLog({
        workspaceId: auth.workspace.id,
        userId: auth.user.id,
        action: "webform.webhook_secret.reveal",
        entityType: "webform",
        entityId: webform.id,
        req,
      })
    }

    return NextResponse.json({ webhookSecret }, { headers: NO_STORE_HEADERS })
  }
)

/** Secret'ni yangilaydi (eski secret darhol bekor bo'ladi) — faqat settings:edit + CSRF. */
export const POST = withAuth<RouteParams>(
  async (req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
    const permissions = await getWebformSettingsPermissions(auth)
    if (!permissions.canEdit) {
      return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
    }

    const webform = await prisma.webform.findFirst({
      where: { id: params.id, workspaceId: auth.workspace.id, deletedAt: null },
      select: { id: true, webhookSecret: true },
    })
    if (!webform) {
      return NextResponse.json({ error: "Veb-forma topilmadi" }, { status: 404 })
    }

    const webhookSecret = generateWebformWebhookSecret()
    await prisma.webform.update({
      where: { id: webform.id },
      data: { webhookSecret: encryptWebformWebhookSecret(webhookSecret) },
    })

    await recordAuditLog({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
      action: "webform.webhook_secret.regenerate",
      entityType: "webform",
      entityId: webform.id,
      payload: { hadPreviousSecret: Boolean(webform.webhookSecret) },
      req,
    })

    return NextResponse.json({ webhookSecret }, { headers: NO_STORE_HEADERS })
  }
)
