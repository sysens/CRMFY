import type { AuthContext } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { orgStructureService } from "@/lib/server/services/org-structure"

interface ScopedPipeline {
  id: string
  departmentId: string | null
  orgUnitId: string | null
}

interface ScopedStage {
  id: string
  pipelineId: string
  pipeline: ScopedPipeline
}

interface ScopeFailure {
  error: string
  status: 403 | 404
}

type ScopeResult<T> = { value: T; failure?: never } | { value?: never; failure: ScopeFailure }

export async function resolveAuthOrgUnitId(auth: AuthContext, workspaceId: string): Promise<string | null> {
  if (!auth.membership) return null
  return (
    auth.membership.orgUnitId ??
    await orgStructureService.resolveMembershipOrgUnitId(
      workspaceId,
      auth.membership.branchId ?? null,
      auth.membership.departmentId ?? null
    )
  )
}

async function resolveTargetOrgUnitId(
  workspaceId: string,
  orgUnitId: string | null,
  departmentId: string | null
): Promise<string | null> {
  if (orgUnitId) {
    return orgUnitId
  }

  if (departmentId) {
    return orgStructureService.resolveMembershipOrgUnitId(workspaceId, null, departmentId)
  }

  return orgStructureService.getWorkspaceRootOrgUnitId(workspaceId)
}

export async function canAccessPipelineScope(
  auth: AuthContext,
  workspaceId: string,
  scope: { orgUnitId: string | null; departmentId: string | null }
): Promise<boolean> {
  if (!auth.membership) return false
  if (await hasPermissionForAuth(auth, "workspace:manage")) return true

  const viewerOrgUnitId = await resolveAuthOrgUnitId(auth, workspaceId)
  if (!viewerOrgUnitId) {
    return false
  }

  const targetOrgUnitId = await resolveTargetOrgUnitId(
    workspaceId,
    scope.orgUnitId,
    scope.departmentId
  )

  return orgStructureService.isOrgUnitInScope(workspaceId, viewerOrgUnitId, targetOrgUnitId)
}

export async function ensurePipelineScope(
  auth: AuthContext,
  workspaceId: string,
  pipelineId: string
): Promise<ScopeResult<ScopedPipeline>> {
  const pipeline = await prisma.pipeline.findFirst({
    where: { id: pipelineId, workspaceId },
    select: { id: true, departmentId: true, orgUnitId: true },
  })

  if (!pipeline) {
    return { failure: { error: "Pipeline not found", status: 404 } }
  }

  if (!(await canAccessPipelineScope(auth, workspaceId, pipeline))) {
    return { failure: { error: "Forbidden: Pipeline outside of your org scope", status: 403 } }
  }

  return { value: pipeline }
}

export async function ensureStageScope(
  auth: AuthContext,
  workspaceId: string,
  stageId: string
): Promise<ScopeResult<ScopedStage>> {
  const stage = await prisma.stage.findFirst({
    where: { id: stageId, workspaceId, deletedAt: null },
    select: {
      id: true,
      pipelineId: true,
      pipeline: {
        select: {
          id: true,
          departmentId: true,
          orgUnitId: true,
        },
      },
    },
  })

  if (!stage) {
    return { failure: { error: "Stage not found", status: 404 } }
  }

  if (!(await canAccessPipelineScope(auth, workspaceId, stage.pipeline))) {
    return { failure: { error: "Forbidden: Stage outside of your org scope", status: 403 } }
  }

  return { value: stage }
}
