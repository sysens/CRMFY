import { Role } from "@prisma/client"
import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { withCache, invalidateCache, CACHE_TTL } from "@/lib/server/cache"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"

const createSchema = z.object({
  name: z.string().trim().min(1),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const cacheKey = `pipelines:${auth.workspace.id}`
  const pipelines = await withCache(cacheKey, CACHE_TTL.PIPELINES, async () => {
    let list = await prisma.pipeline.findMany({
      where: { workspaceId: auth.workspace.id, deletedAt: null },
      include: { stages: { where: { deletedAt: null }, orderBy: { order: "asc" } } },
      orderBy: { createdAt: "asc" },
    })

    if (list.length === 0) {
      const defaultPipeline = await prisma.pipeline.create({
        data: {
          workspaceId: auth.workspace.id,
          name: "Main Pipeline",
          stages: {
            create: [
              { name: "New", order: 1, color: "#3b82f6", workspaceId: auth.workspace.id, creatorId: auth.user.id, workspaceName: auth.workspace.name, pipelineName: "Main Pipeline", creatorName: auth.user.name },
              { name: "Contacted", order: 2, color: "#6366f1", workspaceId: auth.workspace.id, creatorId: auth.user.id, workspaceName: auth.workspace.name, pipelineName: "Main Pipeline", creatorName: auth.user.name },
              { name: "Qualified", order: 3, color: "#a855f7", workspaceId: auth.workspace.id, creatorId: auth.user.id, workspaceName: auth.workspace.name, pipelineName: "Main Pipeline", creatorName: auth.user.name },
              { name: "Proposal", order: 4, color: "#ec4899", workspaceId: auth.workspace.id, creatorId: auth.user.id, workspaceName: auth.workspace.name, pipelineName: "Main Pipeline", creatorName: auth.user.name },
              { name: "Negotiation", order: 5, color: "#f43f5e", workspaceId: auth.workspace.id, creatorId: auth.user.id, workspaceName: auth.workspace.name, pipelineName: "Main Pipeline", creatorName: auth.user.name },
              { name: "Closed Won", order: 6, color: "#10b981", workspaceId: auth.workspace.id, creatorId: auth.user.id, workspaceName: auth.workspace.name, pipelineName: "Main Pipeline", creatorName: auth.user.name },
              { name: "Closed Lost", order: 7, color: "#94a3b8", workspaceId: auth.workspace.id, creatorId: auth.user.id, workspaceName: auth.workspace.name, pipelineName: "Main Pipeline", creatorName: auth.user.name },
            ]
          }
        },
        include: { stages: { orderBy: { order: "asc" } } }
      })
      list = [defaultPipeline]
    }
    return list
  })

  return jsonSuccess({ pipelines })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    requireRole(auth, Role.admin)
  } catch {
    return forbidden()
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const pipeline = await prisma.pipeline.create({
    data: { workspaceId: auth.workspace.id, name: parsed.data.name },
  })

  await invalidateCache(`pipelines:${auth.workspace.id}`)

  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: "pipeline",
    entityId: pipeline.id,
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    payload: { name: pipeline.name }
  })

  return jsonSuccess({ pipeline })
})
