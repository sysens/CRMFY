import { Provider, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"

const connectSchema = z.object({
  phoneNumber: z.string().min(5, "WhatsApp raqamini kiriting"),
  name: z.string().trim().min(1).max(100).optional(),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  requireRole(auth, Role.admin)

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

  const existing = await prisma.channelAccount.findFirst({
    where: { workspaceId, provider: Provider.whatsapp },
  })

  const account = existing
    ? await prisma.channelAccount.update({
        where: { id: existing.id },
        data: {
          name: name?.trim() || existing.name || "WhatsApp",
          externalId: phoneNumber.trim(),
          status: "connected",
        },
      })
    : await prisma.channelAccount.create({
        data: {
          workspaceId,
          provider: Provider.whatsapp,
          name: name?.trim() || "WhatsApp",
          externalId: phoneNumber.trim(),
          accessTokenEncrypted: "ENV_CONFIGURED",
          status: "connected",
        },
      })

  return NextResponse.json({
    success: true,
    account: {
      id: account.id,
      name: account.name,
      phoneNumber: account.externalId,
      status: account.status,
      createdAt: account.createdAt,
    },
  })
}
