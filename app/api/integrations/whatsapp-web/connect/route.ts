import { Provider } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { encryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { inspectWhatsAppAuthState } from "@/lib/server/whatsapp-auth-state"
import { createWhatsAppClient, disconnectClient } from "@/lib/server/whatsapp-client"
import {
  connectWhatsApp,
  disconnectWhatsApp,
  isWhatsAppServiceConfigured,
} from "@/lib/server/whatsapp-service"
import { findWhatsAppWebAccountForUser } from "@/lib/server/whatsapp-accounts"
import { Role } from "@/lib/shared/workspace-role"
import { getPersonalConnectBlockReason } from "../../_lib/personal-connect"

const connectSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  // Personal integration: the caller only manages their own WhatsApp Web session.
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit", { personalAccount: true }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const parsed = connectSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const { name } = parsed.data

  try {
    let account = await findWhatsAppWebAccountForUser(workspaceId, auth.user.id, {
      claimLegacyForUserId: auth.membership.role === Role.admin ? auth.user.id : undefined,
    })

    // Telefon hali bog'langan (vaqtincha uzilish) bo'lsa saqlangan sessiya bilan qayta ulanamiz:
    // authState'ni tozalash uni yaroqsiz qiladi va QR'ni qayta skanerlashni talab qiladi.
    const resumeSession =
      account !== null &&
      account.status !== "disconnected" &&
      account.whatsappSession !== null &&
      account.whatsappSession.status !== "disconnected" &&
      inspectWhatsAppAuthState(account.whatsappSession.authState) === "registered"

    // Allaqachon bog'langan telefon ishlashda davom etadi, faqat yangi ulanish cheklanadi
    const blockReason = resumeSession ? null : await getPersonalConnectBlockReason(auth)
    if (blockReason) return NextResponse.json({ error: blockReason }, { status: 403 })

    // DB'dan oldin: eski socketni to'xtatib bo'lmasa (xizmat ishlamayapti) sessiyaga tegmaymiz.
    // Sessiya qayta ishlatilmasa kalitlari o'chadi: eski qurilma telefon ro'yxatidan ham chiqariladi.
    if (account) {
      if (isWhatsAppServiceConfigured()) {
        await disconnectWhatsApp(account.id, { logout: !resumeSession })
      } else {
        await disconnectClient(account.id, { logout: !resumeSession })
      }
    }

    if (!account) {
      account = await prisma.channelAccount.create({
        data: {
          workspaceId,
          userId: auth.user.id,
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
          userId: auth.user.id,
          name: name ?? account.name,
          status: "connecting",
          // Re-pairing reuses a soft-disconnected row so the chat history stays attached.
          disconnectedAt: null,
          credentials: {
            integrationType: "whatsapp_web",
          },
        },
        include: { whatsappSession: true },
      })
    }

    if (resumeSession) {
      await prisma.whatsAppSession.update({
        where: { channelAccountId: account.id },
        data: { status: "connecting", qrCode: null },
      })
    } else if (!account.whatsappSession) {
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
      createWhatsAppClient(account.id, workspaceId).catch((err: unknown) => {
        logger.error({ err }, "[whatsapp] createWhatsAppClient error (async)")
      })
    }

    return NextResponse.json({
      success: true,
      channelAccountId: account.id,
      status: "connecting",
      resumed: resumeSession,
      message: resumeSession ? "Saqlangan sessiya bilan qayta ulanmoqda..." : "QR kod tayyorlanmoqda...",
    })
  } catch (error) {
    logger.error({ err: error }, "WhatsApp QR connect error")
    return NextResponse.json(
      { error: "WhatsApp'ga ulanib bo'lmadi. Birozdan keyin qayta urinib ko'ring." },
      { status: 503 }
    )
  }
}
