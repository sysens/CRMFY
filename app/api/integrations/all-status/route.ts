import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const accounts = await prisma.channelAccount.findMany({
    where: {
      workspaceId: auth.workspace.id,
    },
    select: {
      id: true,
      name: true,
      provider: true,
      status: true,
    },
  })

  const failedAccounts = accounts.filter(
    (acc) => acc.status === "error" || acc.status === "disconnected"
  )

  return NextResponse.json({
    failed: failedAccounts.map((acc) => ({
      id: acc.id,
      name: acc.name,
      provider: acc.provider.toLowerCase(),
      status: acc.status,
    })),
    total: accounts.length,
  })
}
