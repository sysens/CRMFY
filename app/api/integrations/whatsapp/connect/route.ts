import { Provider } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { findWhatsAppCloudAccountForWorkspace } from "@/lib/server/whatsapp-accounts"

const connectSchema = z.object({
  phoneNumber: z.string().min(5, "WhatsApp raqamini kiriting"),
  name: z.string().trim().min(1).max(100).optional(),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN

  if (!phoneNumberId || !accessToken) {
    return NextResponse.json({ 
      error: ".env da WHATSAPP_PHONE_NUMBER_ID va WHATSAPP_ACCESS_TOKEN sozlang" 
    }, { status: 400 })
  }

  const body = await req.json().catch(() => null)
  const parsed = connectSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const { phoneNumber, name } = parsed.data

  const existing = await findWhatsAppCloudAccountForWorkspace(workspaceId)

  const account = existing
    ? await prisma.channelAccount.update({
        where: { id: existing.id },
        data: {
          name: name?.trim() || existing.name || "WhatsApp",
          externalId: phoneNumberId,
          status: "connected",
          credentials: {
            integrationType: "cloud_api",
            phoneNumber: phoneNumber.trim(),
            phoneNumberId,
          },
        },
      })
    : await prisma.channelAccount.create({
        data: {
          workspaceId,
          provider: Provider.whatsapp,
          name: name?.trim() || "WhatsApp",
          externalId: phoneNumberId,
          accessTokenEncrypted: "ENV_CONFIGURED",
          status: "connected",
          credentials: {
            integrationType: "cloud_api",
            phoneNumber: phoneNumber.trim(),
            phoneNumberId,
          },
        },
      })

  void notifyIntegrationActivity({
    event: "connected",
    provider: "whatsapp",
    channelAccountId: account.id,
    workspaceId,
    actorUserId: auth.user.id,
    status: account.status,
    reason: "whatsapp_cloud_connected",
  }).catch((error: unknown) => {
    logger.warn({ err: error, channelAccountId: account.id }, "[monitoring-bot] failed to report WhatsApp cloud connect")
  })

  return NextResponse.json({
    success: true,
    account: {
      id: account.id,
      name: account.name,
      phoneNumber: phoneNumber.trim(),
      status: account.status,
      createdAt: account.createdAt,
    },
  })
}
