import { Provider, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { encryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { createWhatsAppClient, disconnectClient } from "@/lib/server/whatsapp-client"
import {
  connectWhatsApp,
  disconnectWhatsApp,
  isWhatsAppServiceConfigured,
} from "@/lib/server/whatsapp-service"
import { findWhatsAppWebAccountForWorkspace } from "@/lib/server/whatsapp-accounts"
import { logger } from "@/lib/server/logger"

const connectSchema = z.object({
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

  const body = await req.json().catch(() => ({}))
  const parsed = connectSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const { name } = parsed.data

  try {
    let account = await findWhatsAppWebAccountForWorkspace(workspaceId)

    if (!account) {
      account = await prisma.channelAccount.create({
        data: {
          workspaceId,
          provider: Provider.whatsapp,
          name: name ?? "WhatsApp Account",
          accessTokenEncrypted: "",
          status: "connecting",
          credentials: {
            integrationType: "whatsapp_web",
          },
        },
        include: { whatsappSession: true },
      })
    } else {
      account = await prisma.channelAccount.update({
        where: { id: account.id },
        data: {
          name: name ?? account.name,
          status: "connecting",
          credentials: {
            integrationType: "whatsapp_web",
          },
        },
        include: { whatsappSession: true },
      })
    }

    // Force a clean QR login attempt every time this endpoint is called
    if (isWhatsAppServiceConfigured()) {
      await disconnectWhatsApp(account.id).catch(() => {})
    } else {
      await disconnectClient(account.id).catch(() => {})
    }

    if (!account.whatsappSession) {
      await prisma.whatsAppSession.create({
        data: {
          workspaceId,
          channelAccountId: account.id,
          authState: encryptSecret("{}"),
          status: "connecting",
          phoneNumber: null,
          qrCode: null,
          connectedJid: null,
          connectedName: null,
        },
      })
    } else {
      await prisma.whatsAppSession.update({
        where: { channelAccountId: account.id },
        data: {
          status: "connecting",
          phoneNumber: null,
          authState: encryptSecret("{}"),
          qrCode: null,
          connectedJid: null,
          connectedName: null,
        },
      })
    }

    if (isWhatsAppServiceConfigured()) {
      await connectWhatsApp(account.id, workspaceId)
    } else {
      createWhatsAppClient(account.id, workspaceId).catch((err) => {
        logger.error({ err }, "[whatsapp] createWhatsAppClient error (async)")
      })
    }

    return NextResponse.json({
      success: true,
      channelAccountId: account.id,
      status: "connecting",
      message: "QR kod tayyorlanmoqda...",
    })
    } catch (error) {
      logger.error({ err: error }, "WhatsApp QR connect error")
      const message = error instanceof Error ? error.message : "Ulashda xatolik"
      return NextResponse.json({ error: message }, { status: 400 })
    }
}
