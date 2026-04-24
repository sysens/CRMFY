import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { resolveAuthOrgUnitId } from "@/lib/server/pipeline-scope"
import { orgStructureService } from "@/lib/server/services/org-structure"

interface AnalyticsScopeResolution {
  orgUnitId?: string
  departmentId?: string
  includeLegacyUnscoped: boolean
}

interface AnalyticsScopeFailure {
  error: string
  status: 400 | 403
}

type AnalyticsScopeResult =
  | { value: AnalyticsScopeResolution; failure?: never }
  | { value?: never; failure: AnalyticsScopeFailure }

interface ResolveAnalyticsScopeInput {
  auth: AuthenticatedContext
  requestedOrgUnitId?: string
  requestedDepartmentId?: string
  canViewAllScope: boolean
}

export async function resolveAnalyticsScope(
  input: ResolveAnalyticsScopeInput
): Promise<AnalyticsScopeResult> {
  const workspaceId = input.auth.workspace.id
  const snapshot = await orgStructureService.listSnapshot(workspaceId)

  const requestedDepartmentId = input.requestedDepartmentId?.trim() || undefined
  let requestedOrgUnitId = input.requestedOrgUnitId?.trim() || undefined

  if (requestedOrgUnitId) {
    const matchedOrgUnit = snapshot.flatUnits.find((unit) => unit.id === requestedOrgUnitId)
    if (!matchedOrgUnit) {
      return {
        failure: {
          error: "Tanlangan tashkiliy birlik topilmadi",
          status: 400,
        },
      }
    }
  }

  if (requestedDepartmentId) {
    const departmentUnit = snapshot.flatUnits.find(
      (unit) => unit.compatibility.departmentId === requestedDepartmentId
    )

    if (!departmentUnit) {
      return {
        failure: {
          error: "Tanlangan bo'lim topilmadi",
          status: 400,
        },
      }
    }

    requestedOrgUnitId ??= departmentUnit.id
  }

  if (input.canViewAllScope) {
    return {
      value: {
        orgUnitId: requestedOrgUnitId,
        departmentId: requestedDepartmentId,
        includeLegacyUnscoped: !requestedOrgUnitId && !requestedDepartmentId,
      },
    }
  }

  const viewerOrgUnitId = await resolveAuthOrgUnitId(input.auth, workspaceId)
  if (!viewerOrgUnitId) {
    return {
      failure: {
        error: "Sizning tashkiliy scope aniqlanmadi",
        status: 403,
      },
    }
  }

  if (requestedOrgUnitId) {
    const allowed = await orgStructureService.isOrgUnitInScope(
      workspaceId,
      viewerOrgUnitId,
      requestedOrgUnitId
    )

    if (!allowed) {
      return {
        failure: {
          error: "Tanlangan tashkiliy birlik sizning scope'ingizdan tashqarida",
          status: 403,
        },
      }
    }
  }

  return {
    value: {
      orgUnitId: requestedOrgUnitId ?? viewerOrgUnitId,
      departmentId: requestedDepartmentId ?? input.auth.member.departmentId ?? undefined,
      includeLegacyUnscoped: !requestedOrgUnitId && !requestedDepartmentId,
    },
  }
}
