import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.user.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  if (!auth.workspace) return NextResponse.json({ error: "Workspace not found" }, { status: 400 })
  const workspaceId = auth.workspace.id
  const url = new URL(req.url)
  const limit = Math.min(parseInt(url.searchParams.get("limit") || "50"), 100)
  const offset = parseInt(url.searchParams.get("offset") || "0")
  const provider = url.searchParams.get("provider")
  const status = url.searchParams.get("status")

  const where: Prisma.WebhookLogWhereInput = { workspaceId }
  if (provider) where.provider = provider as Prisma.EnumProviderFilter
  if (status) where.status = status

  const [total, logs] = await prisma.$transaction([
    prisma.webhookLog.count({ where }),
    prisma.webhookLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    }),
  ])

  return NextResponse.json({ logs, total })
}
