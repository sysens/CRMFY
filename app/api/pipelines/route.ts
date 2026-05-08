import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import { prisma } from "@/lib/server/db"
import { pipelineService } from "@/lib/server/services"
import { canAccessPipelineScope } from "@/lib/server/pipeline-scope"

const createSchema = z.object({
  name: z.string().trim().min(1),
  departmentId: z.string().trim().min(1).nullable().optional(),
  orgUnitId: z.string().trim().min(1).nullable().optional(),
})

type PipelinePurpose = "deals" | "applications" | "leads" | null
type PipelineItem = Awaited<ReturnType<typeof pipelineService.listWithDefault>>[number]

interface PipelineScopeLookup {
  departmentNames: Map<string, string>
  orgUnitNames: Map<string, string>
}

function normalizeScopeName(value: string | null | undefined): string {
  return (value ?? "").trim().toLocaleLowerCase("uz-UZ")
}

function matchesScope(value: string, keywords: readonly string[]): boolean {
  return keywords.some((keyword) => value.includes(keyword))
}

function pipelineMatchesPurpose(
  pipeline: PipelineItem,
  purpose: PipelinePurpose,
  lookup: PipelineScopeLookup
): boolean {
  if (!purpose) return true

  const scope = [
    normalizeScopeName(pipeline.name),
    normalizeScopeName(pipeline.departmentId ? lookup.departmentNames.get(pipeline.departmentId) : null),
    normalizeScopeName(pipeline.orgUnitId ? lookup.orgUnitNames.get(pipeline.orgUnitId) : null),
  ].join(" ")

  if (purpose === "applications") {
    return matchesScope(scope, ["hujjat", "document"])
  }

  if (purpose === "leads") {
    return matchesScope(scope, ["call center", "callcenter", "lid", "lead"])
  }

  return matchesScope(scope, ["sotuv", "sales", "bitim", "deal"]) || !matchesScope(scope, ["hujjat", "document", "call center", "callcenter"])
}

async function buildPipelineScopeLookup(workspaceId: string, pipelines: PipelineItem[]): Promise<PipelineScopeLookup> {
  const departmentIds = [...new Set(pipelines.map((pipeline) => pipeline.departmentId).filter((id): id is string => Boolean(id)))]
  const orgUnitIds = [...new Set(pipelines.map((pipeline) => pipeline.orgUnitId).filter((id): id is string => Boolean(id)))]

  const [departments, orgUnits] = await Promise.all([
    departmentIds.length > 0
      ? prisma.department.findMany({
          where: { workspaceId, id: { in: departmentIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    orgUnitIds.length > 0
      ? prisma.orgUnit.findMany({
          where: { workspaceId, id: { in: orgUnitIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ])

  return {
    departmentNames: new Map(departments.map((department) => [department.id, department.name])),
    orgUnitNames: new Map(orgUnits.map((orgUnit) => [orgUnit.id, orgUnit.name])),
  }
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "pipelines", "view"))) {
    return forbidden("Missing permission: pipelines:view")
  }

  const pipelines = await pipelineService.listWithDefault(
    auth.workspace.id,
    auth.user.id,
    auth.user.name,
    auth.workspace.name
  )

  const visiblePipelines =
    auth.user.isAdmin || auth.member.role === "admin"
      ? pipelines
      : (await Promise.all(
          pipelines.map(async (pipeline) => {
            const isVisible = await canAccessPipelineScope(auth, auth.workspace.id, {
              departmentId: pipeline.departmentId ?? null,
              orgUnitId: pipeline.orgUnitId ?? null,
            })
            return isVisible ? pipeline : null
          })
        )).filter((pipeline): pipeline is (typeof pipelines)[number] => pipeline !== null)

  const purpose = z.enum(["deals", "applications", "leads"]).nullable().catch(null).parse(req.nextUrl.searchParams.get("purpose"))
  const scopeLookup = await buildPipelineScopeLookup(auth.workspace.id, visiblePipelines)
  const scopedPipelines = visiblePipelines.filter((pipeline) => pipelineMatchesPurpose(pipeline, purpose, scopeLookup))

  return jsonSuccess({ pipelines: scopedPipelines })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "pipelines", "create"))) {
    return forbidden("Missing permission: pipelines:create")
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
  }

  if (parsed.data.departmentId) {
    const departmentExists = await pipelineService.departmentExists(auth.workspace.id, parsed.data.departmentId)
    if (!departmentExists) {
      return badRequest("Bo'lim topilmadi")
    }
  }

  if (parsed.data.orgUnitId) {
    const orgUnitExists = await pipelineService.orgUnitExists(auth.workspace.id, parsed.data.orgUnitId)
    if (!orgUnitExists) {
      return badRequest("Org unit topilmadi")
    }
  }

  const pipeline = await pipelineService.create({
    workspaceId: auth.workspace.id,
    name: parsed.data.name,
    departmentId: parsed.data.departmentId ?? null,
    orgUnitId: parsed.data.orgUnitId ?? null,
  })

  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: "pipeline",
    entityId: pipeline.id,
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    payload: {
      name: pipeline.name,
      departmentId: pipeline.departmentId,
      orgUnitId: pipeline.orgUnitId,
    }
  })

  return jsonSuccess({ pipeline })
})
