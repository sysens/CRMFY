import { NextRequest, NextResponse } from "next/server"

import { getAppUrlBase } from "@/lib/server/app-url"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { softDisconnectChannelAccount } from "../../_lib/channel-account-lifecycle"
import {
  findWhatsAppCloudAccountForWorkspace,
  getWhatsAppCloudPhoneNumber,
} from "@/lib/server/whatsapp-accounts"

function buildWebhookUrl(req: NextRequest) {
  const origin = getAppUrlBase(new URL(req.url).origin)
  return `${origin}/api/public/whatsapp/webhook`
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }

  const account = await findWhatsAppCloudAccountForWorkspace(auth.workspace.id)

  const webhookUrl = buildWebhookUrl(req)
  const verifyTokenConfigured = Boolean(process.env.WHATSAPP_VERIFY_TOKEN)
  // Serverdagi umumiy raqamni faqat platforma administratori ulay oladi (connect route'ga qarang).
  const apiConfigured =
    auth.user.isAdmin && Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN)

  // A soft-disconnected row only keeps history; report it as not connected.
  if (!account || account.status === "disconnected") {
    return NextResponse.json({ account: null, webhookUrl, verifyTokenConfigured, apiConfigured })
  }

  return NextResponse.json({
    account: {
      id: account.id,
      name: account.name,
      phoneNumber: getWhatsAppCloudPhoneNumber(account.credentials) || undefined,
      status: account.status,
      createdAt: account.createdAt,
    },
    webhookUrl,
    verifyTokenConfigured,
    apiConfigured,
  })
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const account = await findWhatsAppCloudAccountForWorkspace(auth.workspace.id)

  if (!account || account.status === "disconnected") {
    return NextResponse.json({ error: "WhatsApp integratsiyasi topilmadi" }, { status: 404 })
  }

  // Soft disconnect: keep the row so conversations/messages survive; tokens are wiped.
  await softDisconnectChannelAccount({ workspaceId: auth.workspace.id, channelAccountId: account.id })

  void notifyIntegrationActivity({
    event: "disconnected",
    provider: "whatsapp",
    channelAccountId: account.id,
    workspaceId: auth.workspace.id,
    actorUserId: auth.user.id,
    status: "disconnected",
    reason: "whatsapp_cloud_disconnected",
  }).catch((error: unknown) => {
    logger.warn({ err: error, channelAccountId: account.id }, "[monitoring-bot] failed to report WhatsApp cloud disconnect")
  })

  return NextResponse.json({ success: true })
}
