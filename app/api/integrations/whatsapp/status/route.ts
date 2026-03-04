import { Provider, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAppUrlBase } from "@/lib/server/app-url"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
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
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const account = await findWhatsAppCloudAccountForWorkspace(auth.workspace.id)

  const webhookUrl = buildWebhookUrl(req)
  const verifyTokenConfigured = Boolean(process.env.WHATSAPP_VERIFY_TOKEN)
  const apiConfigured = Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN)

  if (!account) {
    return NextResponse.json(
      { account: null, webhookUrl, verifyTokenConfigured, apiConfigured },
      { status: 404 }
    )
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
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const account = await findWhatsAppCloudAccountForWorkspace(auth.workspace.id)

  if (!account) {
    return NextResponse.json({ error: "WhatsApp integratsiyasi topilmadi" }, { status: 404 })
  }

  await prisma.channelAccount.delete({ where: { id: account.id } })

  return NextResponse.json({ success: true })
}
