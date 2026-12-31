import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { salesScriptService } from "@/lib/server/services/sales-script/sales-script.service"
import { findScriptStart, SCRIPT_START_MISSING_MESSAGE } from "@/lib/shared/sales-script"

export const dynamic = "force-dynamic"

type RouteParams = { id: string }

const nodeSchema = z.object({
  id: z.string().min(1).optional(),
  parentId: z.string().nullable().optional(),
  type: z.enum(["question", "instruction", "objection_handler", "close"]),
  title: z.string().max(255),
  content: z.string(),
  order: z.number().int().default(0),
  options: z.array(z.object({ label: z.string(), nextNodeId: z.string().min(1).optional() })).optional(),
  tags: z.array(z.string()).optional(),
})

type ScriptValidationPayload = {
  isActive?: boolean
  nodes?: Array<{
    id?: string
    parentId?: string | null
    order: number
    title: string
    content: string
  }>
}

function validatePublishedScript(value: ScriptValidationPayload, ctx: z.RefinementCtx): void {
  if (value.isActive !== true) {
    return
  }

  if (!value.nodes?.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["nodes"],
      message: "Published skript uchun kamida bitta tugun kerak",
    })
    return
  }

  if (!findScriptStart(value.nodes)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["nodes"], message: SCRIPT_START_MISSING_MESSAGE })
  }

  value.nodes.forEach((node, index) => {
    if (!node.title.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["nodes", index, "title"],
        message: "Sarlavha majburiy",
      })
    }

    if (!node.content.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["nodes", index, "content"],
        message: "Kontent majburiy",
      })
    }
  })
}

const updateSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
  nodes: z.array(nodeSchema).optional(),
}).superRefine(validatePublishedScript)

async function getScriptOrNull(workspaceId: string, id: string) {
  return salesScriptService.getById(workspaceId, id)
}

// withAuth params'ni allaqachon resolve qilib 3-argument sifatida beradi (ctx.params emas).
export const GET = withAuth<RouteParams>(async (_req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
    return forbidden("Ruxsat yo'q")
  }

  const scriptId = params?.id
  if (!scriptId) {
    return notFound("Topilmadi")
  }

  const script = await getScriptOrNull(auth.workspace.id, scriptId)
  if (!script) {
    return notFound("Skript topilmadi")
  }

  return jsonSuccess({ script })
})

export const PATCH = withAuth<RouteParams>(async (req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Ruxsat yo'q")
  }

  const scriptId = params?.id
  if (!scriptId) {
    return notFound("Topilmadi")
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten())
  }

  const existing = await getScriptOrNull(auth.workspace.id, scriptId)
  if (!existing) {
    return notFound("Skript topilmadi")
  }

  const { name, description, isActive, nodes } = parsed.data

  const script = await salesScriptService.update(auth.workspace.id, scriptId, {
    ...(name !== undefined ? { name } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
    ...(nodes !== undefined ? { nodes } : {}),
  })

  if (!script) {
    return notFound("Skript topilmadi")
  }

  return jsonSuccess({ script })
})

export const DELETE = withAuth<RouteParams>(async (_req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Ruxsat yo'q")
  }

  const scriptId = params?.id
  if (!scriptId) {
    return notFound("Topilmadi")
  }

  const existing = await getScriptOrNull(auth.workspace.id, scriptId)
  if (!existing) {
    return notFound("Skript topilmadi")
  }

  const deleted = await salesScriptService.delete(auth.workspace.id, scriptId)
  if (!deleted) {
    return notFound("Skript topilmadi")
  }
  return jsonSuccess({ success: true })
})
