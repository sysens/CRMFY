import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { findWhatsAppWebAccountForUser } from "@/lib/server/whatsapp-accounts"
import { Role } from "@/lib/shared/workspace-role"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit", { personalAccount: true }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id

  const account = await findWhatsAppWebAccountForUser(workspaceId, auth.user.id, {
    claimLegacyForUserId: auth.membership.role === Role.admin ? auth.user.id : undefined,
  })

  if (!account || !account.whatsappSession) {
    return NextResponse.json({ status: "not_configured", qrCode: null })
  }

  const session = account.whatsappSession

  if (session.status === "pairing_code_ready") {
    return NextResponse.json({ status: "disconnected", qrCode: null })
  }

  const hasQrCode = typeof session.qrCode === "string" && session.qrCode.length > 0
  const responseStatus = hasQrCode && session.status !== "connected" ? "qr_ready" : session.status

  return NextResponse.json({
    status: responseStatus,
    qrCode: hasQrCode && responseStatus !== "connected" ? session.qrCode : null,
    channelAccountId: account.id,
  })
}
