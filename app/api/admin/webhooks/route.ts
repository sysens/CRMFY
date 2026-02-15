import { NextRequest, NextResponse } from "next/server"
import { Prisma, Provider } from "@prisma/client"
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
  const limitParam = parseInt(url.searchParams.get("limit") || "50")
  const offsetParam = parseInt(url.searchParams.get("offset") || "0")
  const limit = Math.min(100, Math.max(1, Number.isNaN(limitParam) ? 50 : limitParam))
  const offset = Number.isNaN(offsetParam) ? 0 : Math.max(0, offsetParam)
  const providerParam = url.searchParams.get("provider")?.trim()
  const status = url.searchParams.get("status")?.trim()

  const where: Prisma.WebhookLogWhereInput = { workspaceId }
  if (providerParam && Object.values(Provider).includes(providerParam as Provider)) {
    where.provider = providerParam as Provider
  }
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
