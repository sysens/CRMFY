import type { NextResponse } from "next/server"

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { badRequest, conflict, forbidden, notFound, type ApiErrorResponse } from "@/lib/server/responses"
import type { WorkflowActor } from "@/lib/server/services/workflow"
import { isWorkflowServiceError } from "@/lib/server/services/workflow/workflow.errors"
import { isWorkspaceRootAdmin } from "@/lib/server/workspace-root-admin"

export function getWorkflowActor(auth: AuthenticatedContext): WorkflowActor {
  return {
    userId: auth.user.id,
    isWorkspaceAdmin: isWorkspaceRootAdmin(auth),
  }
}

/**
 * Workflow servisining domen xatosini HTTP javobga aylantiradi.
 * Boshqa (kutilmagan) xatolar uchun `null` — chaqiruvchi ularni qayta otadi (withAuth → 500).
 */
export function workflowErrorResponse(error: unknown): NextResponse<ApiErrorResponse> | null {
  if (!isWorkflowServiceError(error)) {
    return null
  }
  switch (error.status) {
    case 403:
      return forbidden(error.message)
    case 404:
      return notFound(error.message)
    case 409:
      return conflict(error.message)
    case 400:
    default:
      return badRequest(error.message)
  }
}
