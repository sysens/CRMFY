import { Provider, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { activeClients } from "@/lib/server/whatsapp-client"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  requireRole(auth, Role.admin)

  const workspaceId = auth.workspace.id

  const account = await prisma.channelAccount.findFirst({
    where: { workspaceId, provider: Provider.whatsapp },
    include: { whatsappSession: true },
  })

  if (!account) {
    return NextResponse.json({
      account: null,
      status: "not_configured",
      qrCode: null,
    })
  }

  const session = account.whatsappSession
  const isClientActive = activeClients.has(account.id)

  const rawStatus = session?.status || account.status
  const hasQrCode = Boolean(session?.qrCode)
  const status =
    rawStatus === "pairing_code_ready"
      ? "disconnected"
      : hasQrCode && rawStatus !== "connected"
        ? "qr_ready"
        : rawStatus

  const connected = status === "connected"

  return NextResponse.json({
    account: {
      id: account.id,
      name: account.name,
      phoneNumber: session?.phoneNumber || session?.connectedJid?.split("@")[0] || undefined,
      connectedJid: session?.connectedJid || undefined,
      connectedName: session?.connectedName || undefined,
      status,
      createdAt: account.createdAt.toISOString(),
    },
    connected,
    status,
    qrCode: status === "qr_ready" ? session?.qrCode || null : null,
  })
}
