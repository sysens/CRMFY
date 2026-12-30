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
  status: 400 | 403 | 404
}

/** Lid yoki hujjat voronkasiga tushgan bitim hech qaysi doskada ko'rinmaydi */
export const DEAL_STAGE_REQUIRED_ERROR = "Bitim faqat bitimlar voronkasida ochiladi"

type ScopeResult<T> = { value: T; failure?: never } | { value?: never; failure: ScopeFailure }

interface PipelineScopeAccessContext {
  workspaceManage?: Promise<boolean>
  viewerOrgUnitId?: Promise<string | null>
  targetOrgUnitIds: Map<string, Promise<string | null>>
}

const pipelineScopeContextByAuth = new WeakMap<AuthContext, Map<string, PipelineScopeAccessContext>>()

function getScopeAccessContext(auth: AuthContext, workspaceId: string): PipelineScopeAccessContext {
  let workspaceContexts = pipelineScopeContextByAuth.get(auth)
  if (!workspaceContexts) {
    workspaceContexts = new Map()
    pipelineScopeContextByAuth.set(auth, workspaceContexts)
  }

  let context = workspaceContexts.get(workspaceId)
  if (!context) {
    context = {
      targetOrgUnitIds: new Map(),
    }
    workspaceContexts.set(workspaceId, context)
  }

  return context
}

function getWorkspaceManageAccess(auth: AuthContext, context: PipelineScopeAccessContext): Promise<boolean> {
  context.workspaceManage ??= hasPermissionForAuth(auth, "workspace:manage")
  return context.workspaceManage
}

function getViewerOrgUnitId(
  auth: AuthContext,
  workspaceId: string,
  context: PipelineScopeAccessContext
): Promise<string | null> {
  context.viewerOrgUnitId ??= resolveAuthOrgUnitId(auth, workspaceId)
  return context.viewerOrgUnitId
}

function targetScopeKey(orgUnitId: string | null, departmentId: string | null): string {
  return `${orgUnitId ?? "none"}:${departmentId ?? "none"}`
}

function getTargetOrgUnitId(
  workspaceId: string,
  scope: { orgUnitId: string | null; departmentId: string | null },
  context: PipelineScopeAccessContext
): Promise<string | null> {
  const cacheKey = targetScopeKey(scope.orgUnitId, scope.departmentId)
  const existing = context.targetOrgUnitIds.get(cacheKey)
  if (existing) {
    return existing
  }

  const resolved = resolveTargetOrgUnitId(workspaceId, scope.orgUnitId, scope.departmentId)
  context.targetOrgUnitIds.set(cacheKey, resolved)
  return resolved
}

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
  const accessContext = getScopeAccessContext(auth, workspaceId)
  if (await getWorkspaceManageAccess(auth, accessContext)) return true

  const viewerOrgUnitId = await getViewerOrgUnitId(auth, workspaceId, accessContext)
  if (!viewerOrgUnitId) {
    return false
  }

  const targetOrgUnitId = await getTargetOrgUnitId(
    workspaceId,
    scope,
    accessContext
  )

  return orgStructureService.isOrgUnitInScope(workspaceId, viewerOrgUnitId, targetOrgUnitId)
}

export async function ensurePipelineScope(
  auth: AuthContext,
  workspaceId: string,
  pipelineId: string
): Promise<ScopeResult<ScopedPipeline>> {
  const pipeline = await prisma.pipeline.findFirst({
    // O'chirilgan (trash'dagi) voronka bilan ishlab bo'lmaydi
    where: { id: pipelineId, workspaceId, deletedAt: null },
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
  stageId: string,
  /** Bosqichga bitim qo'yiladigan joylarda beriladi */
  entityType?: "deals"
): Promise<ScopeResult<ScopedStage>> {
  const stage = await prisma.stage.findFirst({
    where: { id: stageId, workspaceId, deletedAt: null, pipeline: { deletedAt: null } },
    select: {
      id: true,
      pipelineId: true,
      pipeline: {
        select: {
          id: true,
          departmentId: true,
          orgUnitId: true,
          entityType: true,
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

  if (entityType && stage.pipeline.entityType !== entityType) {
    return { failure: { error: DEAL_STAGE_REQUIRED_ERROR, status: 400 } }
  }

  return { value: stage }
}
