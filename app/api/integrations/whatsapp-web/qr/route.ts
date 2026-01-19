import { Provider, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  requireRole(auth, Role.admin)

  const workspaceId = auth.workspace.id

  const account = await prisma.channelAccount.findFirst({
    where: { workspaceId, provider: Provider.whatsapp },
    include: { whatsappSession: true },
  })

  if (!account || !account.whatsappSession) {
    return NextResponse.json({ status: "not_configured", qrCode: null })
  }

  const session = account.whatsappSession

  if (session.status === "pairing_code_ready") {
    return NextResponse.json({ status: "disconnected", qrCode: null })
  }

  return NextResponse.json({
    status: session.status,
    qrCode: session.status === "qr_ready" ? session.qrCode : null,
    channelAccountId: account.id,
  })
}
