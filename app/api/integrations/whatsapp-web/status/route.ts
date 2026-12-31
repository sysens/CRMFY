import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { findWhatsAppWebAccountForUser } from "@/lib/server/whatsapp-accounts"
import { checkWhatsAppServiceHealth, isWhatsAppServiceConfigured } from "@/lib/server/whatsapp-service"
import { getWhatsAppPhoneFromJid } from "@/lib/server/whatsapp/jid"
import { Role } from "@/lib/shared/workspace-role"
import { getPersonalConnectBlockReason } from "../../_lib/personal-connect"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "view"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id
  const connectBlockReason = await getPersonalConnectBlockReason(auth)

  const account = await findWhatsAppWebAccountForUser(workspaceId, auth.user.id, {
    claimLegacyForUserId: auth.membership.role === Role.admin ? auth.user.id : undefined,
  })

  if (!account) {
    return NextResponse.json({
      account: null,
      status: "not_configured",
      qrCode: null,
      connectBlockReason,
    })
  }

  const session = account.whatsappSession

  const rawStatus = session?.status || account.status
  const hasQrCode = Boolean(session?.qrCode)
  let status =
    rawStatus === "pairing_code_ready"
      ? "disconnected"
      : hasQrCode && rawStatus !== "connected"
        ? "qr_ready"
        : rawStatus

  // Xizmat to'xtasa bazada "connected" qoladi, lekin xabarlar ketmaydi va kelmaydi.
  if (status === "connected" && isWhatsAppServiceConfigured() && !(await checkWhatsAppServiceHealth())) {
    status = "service_unavailable"
  }

  const connected = status === "connected"

  return NextResponse.json({
    account: {
      id: account.id,
      name: account.name,
      phoneNumber: session?.phoneNumber || getWhatsAppPhoneFromJid(session?.connectedJid) || undefined,
      connectedJid: session?.connectedJid || undefined,
      connectedName: session?.connectedName || undefined,
      status,
      createdAt: account.createdAt.toISOString(),
    },
    connected,
    status,
    qrCode: status === "qr_ready" ? session?.qrCode || null : null,
    connectBlockReason,
  })
}
