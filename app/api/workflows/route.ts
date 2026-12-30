import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import {
  workflowCreateSchema,
  workflowService,
  workflowUpdateSchema,
} from "@/lib/server/services/workflow"
import { workflowErrorResponse } from "./_helpers"

async function ensureWorkflowPermission(
  auth: AuthenticatedContext,
  action: "view" | "create" | "edit" | "delete"
) {
  const allowed = await hasResourceActionForAuth(auth, "workflows", action)
  return allowed ? null : forbidden(`Missing permission: workflows:${action}`)
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const permissionError = await ensureWorkflowPermission(auth, "view")
  if (permissionError) {
    return permissionError
  }

  const workflowId = new URL(req.url).searchParams.get("id")
  if (workflowId) {
    const workflow = await workflowService.getById(auth.workspace.id, workflowId)
    if (!workflow) {
      return notFound("Workflow topilmadi")
    }
    const executions = await workflowService.listExecutions(auth.workspace.id, workflowId)
    return jsonSuccess({ workflow, executions })
  }

  const workflows = await workflowService.list(auth.workspace.id)
  return jsonSuccess({ workflows })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const permissionError = await ensureWorkflowPermission(auth, "create")
  if (permissionError) {
    return permissionError
  }

  const parsed = workflowCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(parsed.error.issues[0].message, parsed.error.flatten().fieldErrors)
  }

  try {
    const workflow = await workflowService.create({
      workspaceId: auth.workspace.id,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      trigger: parsed.data.trigger,
      nodes: parsed.data.nodes,
      isActive: parsed.data.isActive,
    })

    return jsonSuccess({ workflow }, 201)
  } catch (error) {
    const response = workflowErrorResponse(error)
    if (response) {
      return response
    }
    throw error
  }
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const workflowId = new URL(req.url).searchParams.get("id")
  if (!workflowId) {
    return badRequest("Workflow ID required")
  }

  const permissionError = await ensureWorkflowPermission(auth, "edit")
  if (permissionError) {
    return permissionError
  }

  const parsed = workflowUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(parsed.error.issues[0].message, parsed.error.flatten().fieldErrors)
  }

  try {
    const workflow = await workflowService.update(auth.workspace.id, workflowId, parsed.data)
    if (!workflow) {
      return notFound("Workflow topilmadi")
    }

    return jsonSuccess({ workflow })
  } catch (error) {
    const response = workflowErrorResponse(error)
    if (response) {
      return response
    }
    throw error
  }
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const workflowId = new URL(req.url).searchParams.get("id")
  if (!workflowId) {
    return badRequest("Workflow ID required")
  }

  const permissionError = await ensureWorkflowPermission(auth, "delete")
  if (permissionError) {
    return permissionError
  }

  const deleted = await workflowService.delete(auth.workspace.id, workflowId)
  if (!deleted) {
    return notFound("Workflow topilmadi")
  }

  return jsonSuccess({ ok: true })
})
