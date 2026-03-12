import { NextRequest } from "next/server"
import { Prisma, Provider } from "@prisma/client"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { forbidden, jsonSuccess } from "@/lib/server/responses"
import { hasPermissionForAuth } from "@/lib/server/permissions"

function normalizeWebhookStatusFilter(status: string | null): string[] | null {
  if (!status || status === "all") return null

  const normalized = status.trim().toLowerCase()
  switch (normalized) {
    case "success":
    case "processed":
      return ["processed"]
    case "error":
    case "failed":
      return ["failed"]
    default:
      return [status]
  }
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return forbidden("Ruxsat yo'q")
  }

  const workspaceId = auth.workspace.id
  const url = new URL(req.url)
  const limitParam = parseInt(url.searchParams.get("limit") || "50")
  const offsetParam = parseInt(url.searchParams.get("offset") || "0")
  const limit = Math.min(100, Math.max(1, Number.isNaN(limitParam) ? 50 : limitParam))
  const offset = Number.isNaN(offsetParam) ? 0 : Math.max(0, offsetParam)
  const providerParam = url.searchParams.get("provider")?.trim()
  const statusValues = normalizeWebhookStatusFilter(url.searchParams.get("status"))
  const query = url.searchParams.get("q")?.trim()

  const where: Prisma.WebhookLogWhereInput = { workspaceId }
  if (providerParam && Object.values(Provider).includes(providerParam as Provider)) {
    where.provider = providerParam as Provider
  }
  if (statusValues) {
    where.status = statusValues.length === 1 ? statusValues[0] : { in: statusValues }
  }
  if (query) {
    where.OR = [
      { externalEventId: { contains: query, mode: "insensitive" } },
      { message: { contains: query, mode: "insensitive" } },
    ]
  }

  const [total, logs] = await prisma.$transaction([
    prisma.webhookLog.count({ where }),
    prisma.webhookLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    }),
  ])

  return jsonSuccess({ logs, total })
})
