/**
 * Sales Scripts CRUD API
 * GET – List scripts; POST – Create script with nodes
 */
import { NextRequest } from "next/server"
import { z } from "zod"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest } from "@/lib/server/responses"
import { salesScriptService } from "@/lib/server/services/sales-script/sales-script.service"
import { findScriptStart, SCRIPT_START_MISSING_MESSAGE } from "@/lib/shared/sales-script"

export const dynamic = "force-dynamic"

const nodeSchema = z.object({
  id: z.string().min(1).optional(),
  parentId: z.string().nullable().optional(),
  type: z.enum(["question", "instruction", "objection_handler", "close"]),
  title: z.string().max(255),
  content: z.string(),
  order: z.number().int().default(0),
  options: z.array(z.object({ label: z.string(), nextNodeId: z.string().optional() })).optional(),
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

const createSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(500).optional(),
  isActive: z.boolean().optional(),
  nodes: z.array(nodeSchema).optional(),
}).superRefine(validatePublishedScript)

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const activeOnly = new URL(req.url).searchParams.get("activeOnly") === "true"

  // Faol skriptlarni inbox panelida operatorlar o'qiydi; qoralamalar faqat sozlamalar uchun
  const canView =
    (await hasResourceActionForAuth(auth, "settings", "view")) ||
    (activeOnly && (await hasResourceActionForAuth(auth, "inbox", "view")))
  if (!canView) {
    return forbidden("Ruxsat yo'q")
  }

  const scripts = await salesScriptService.list({
    workspaceId: auth.workspace.id,
    activeOnly,
  })

  return jsonSuccess({ scripts })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Ruxsat yo'q")
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return badRequest("Invalid body", parsed.error.flatten())

  const { name, description, isActive = true, nodes = [] } = parsed.data
  const workspaceId = auth.workspace.id

  const script = await salesScriptService.create({
    workspaceId,
    name,
    description,
    isActive,
    nodes,
  })

  return jsonSuccess({ script })
})
