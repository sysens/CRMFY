import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { encryptSecret } from "@/lib/server/crypto"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { disconnectClient } from "@/lib/server/whatsapp-client"
import { disconnectWhatsApp, isWhatsAppServiceConfigured } from "@/lib/server/whatsapp-service"
import { findWhatsAppWebAccountForUser } from "@/lib/server/whatsapp-accounts"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { Role } from "@/lib/shared/workspace-role"
import { softDisconnectChannelAccount } from "../../_lib/channel-account-lifecycle"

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

  const workspaceId = auth.workspace.id

  const account = await findWhatsAppWebAccountForUser(workspaceId, auth.user.id, {
    claimLegacyForUserId: auth.membership.role === Role.admin ? auth.user.id : undefined,
  })

  if (!account) {
    return NextResponse.json({ error: "WhatsApp account topilmadi" }, { status: 404 })
  }

    try {
      try {
        // The session keys are wiped below, so the phone must drop this linked device too.
        if (isWhatsAppServiceConfigured()) {
          await disconnectWhatsApp(account.id, { logout: true })
        } else {
          await disconnectClient(account.id, { logout: true })
        }
      } catch (socketError) {
        // The DB state below is authoritative: a disconnected account is never restored
        // and its inbound/outbound traffic is ignored, so continue with the soft disconnect.
        logger.warn({ err: socketError, channelAccountId: account.id }, "WhatsApp socket disconnect failed")
      }

      // Soft disconnect: keep the WhatsAppSession row (it marks the account as WhatsApp Web,
      // not Cloud API) and the ChannelAccount (chat history); wipe the auth state.
      await prisma.whatsAppSession.updateMany({
        where: { channelAccountId: account.id, workspaceId },
        data: {
          status: "disconnected",
          authState: encryptSecret("{}"),
          qrCode: null,
          connectedJid: null,
          connectedName: null,
          phoneNumber: null,
        },
      })

      await softDisconnectChannelAccount({ workspaceId, channelAccountId: account.id })

      void notifyIntegrationActivity({
        event: "disconnected",
        provider: "whatsapp",
        channelAccountId: account.id,
        workspaceId,
        actorUserId: auth.user.id,
        status: "disconnected",
        reason: "whatsapp_web_disconnected",
      }).catch((notifyError: unknown) => {
        logger.warn({ err: notifyError, channelAccountId: account.id }, "[monitoring-bot] failed to report WhatsApp web disconnect")
      })

      return NextResponse.json({
        success: true,
        message: "WhatsApp uzildi va sessiya o'chirildi (yozishmalar tarixi saqlandi)",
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
