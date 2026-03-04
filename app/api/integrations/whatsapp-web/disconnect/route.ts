import { Provider, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { disconnectClient } from "@/lib/server/whatsapp-client"
import { disconnectWhatsApp, isWhatsAppServiceConfigured } from "@/lib/server/whatsapp-service"
import { findWhatsAppWebAccountForWorkspace } from "@/lib/server/whatsapp-accounts"
import { logger } from "@/lib/server/logger"

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  requireRole(auth, Role.admin)

  const workspaceId = auth.workspace.id

  const account = await findWhatsAppWebAccountForWorkspace(workspaceId)

  if (!account) {
    return NextResponse.json({ error: "WhatsApp account topilmadi" }, { status: 404 })
  }

    try {
      if (isWhatsAppServiceConfigured()) {
        await disconnectWhatsApp(account.id)
      } else {
        await disconnectClient(account.id)
      }

      await prisma.whatsAppSession.delete({
        where: { channelAccountId: account.id },
      }).catch(() => {})

      await prisma.channelAccount.delete({
        where: { id: account.id },
      }).catch(() => {})

      return NextResponse.json({
        success: true,
        message: "WhatsApp uzildi va sessiya o'chirildi",
      })
    } catch (error) {
      logger.error({ err: error }, "WhatsApp disconnect error")
      const message = error instanceof Error ? error.message : "Uzishda xatolik"
      return NextResponse.json(
        { error: message },
        { status: 400 }
      )
    }
}
