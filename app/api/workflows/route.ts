import { NextRequest } from "next/server"
import { z } from "zod"
import { Prisma } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/responses"

type WorkflowJsonValue =
  | string
  | number
  | boolean
  | null
  | WorkflowJsonValue[]
  | { [key: string]: WorkflowJsonValue }

const WORKFLOW_TRIGGER_TYPES = [
  "deal_created",
  "deal_stage_changed",
  "lead_created",
  "application_status_changed",
  "visa_status_changed",
  "deadline_approaching",
] as const

const WORKFLOW_NODE_TYPES = [
  "send_email",
  "send_notification",
  "send_telegram",
  "wait",
  "condition",
  "assign_user",
  "update_status",
] as const

type WorkflowTriggerType = (typeof WORKFLOW_TRIGGER_TYPES)[number]
type WorkflowNodeType = (typeof WORKFLOW_NODE_TYPES)[number]

const workflowJsonValueSchema: z.ZodType<WorkflowJsonValue> = z.lazy(() =>
  z.union([
    z.string().max(2000),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(workflowJsonValueSchema).max(50),
    z.record(z.string().max(80), workflowJsonValueSchema).refine(
      (obj) => Object.keys(obj).length <= 100,
      "Too many object keys"
    ),
  ])
)

const workflowJsonObjectSchema = z.record(z.string().max(80), workflowJsonValueSchema).refine(
  (obj) => Object.keys(obj).length <= 100,
  "Too many object keys"
)

const workflowCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(1000).optional().nullable(),
  trigger: z.object({
    type: z.enum(WORKFLOW_TRIGGER_TYPES),
    config: workflowJsonObjectSchema.optional(),
  }),
  nodes: z.array(z.object({
    id: z.string().min(1).max(120),
    type: z.enum(WORKFLOW_NODE_TYPES),
    config: workflowJsonObjectSchema,
    position: z.object({ x: z.number().finite(), y: z.number().finite() }),
    nextNodes: z.array(z.string().min(1).max(120)).max(20).default([]),
  })).max(50).optional(),
  isActive: z.boolean().default(true),
})

const workflowUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().max(1000).optional().nullable(),
  trigger: z.object({
    type: z.enum(WORKFLOW_TRIGGER_TYPES),
    config: workflowJsonObjectSchema.optional(),
  }).optional(),
  isActive: z.boolean().optional(),
})

const nodesUpdateSchema = z.object({
  nodes: z.array(z.object({
    id: z.string().min(1).max(120),
    type: z.enum(WORKFLOW_NODE_TYPES),
    config: workflowJsonObjectSchema,
    position: z.object({ x: z.number().finite(), y: z.number().finite() }),
    nextNodes: z.array(z.string().min(1).max(120)).max(20).default([]),
  })).max(50),
})

type WorkflowNodeInput = {
  id: string
  type: WorkflowNodeType
  config: Record<string, WorkflowJsonValue>
  position: { x: number; y: number }
  nextNodes: string[]
}

function getStringConfigValue(
  config: Record<string, WorkflowJsonValue>,
  key: string
): string | null {
  const value = config[key]
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

function getNumberConfigValue(
  config: Record<string, WorkflowJsonValue>,
  key: string
): number | null {
  const value = config[key]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function validateNodeConfiguration(node: WorkflowNodeInput, requireComplete: boolean): string | null {
  if (!requireComplete) {
    return null
  }

  switch (node.type) {
    case "send_email":
      return getStringConfigValue(node.config, "subject") && getStringConfigValue(node.config, "message")
        ? null
        : "Email node uchun mavzu va matn majburiy"
    case "send_notification":
      return getStringConfigValue(node.config, "title") && getStringConfigValue(node.config, "message")
        ? null
        : "Bildirishnoma node uchun sarlavha va matn majburiy"
    case "send_telegram":
      return getStringConfigValue(node.config, "message")
        ? null
        : "Telegram node uchun xabar matni majburiy"
    case "wait": {
      const minutes = getNumberConfigValue(node.config, "minutes")
      return minutes !== null && minutes > 0 ? null : "Kutish node uchun musbat daqiqa qiymati majburiy"
    }
    case "assign_user":
      return getStringConfigValue(node.config, "userId")
        ? null
        : "Biriktirish node uchun userId majburiy"
    case "update_status":
      return getStringConfigValue(node.config, "status")
        ? null
        : "Status o'zgartirish node uchun status majburiy"
    case "condition":
      return getStringConfigValue(node.config, "field") &&
        getStringConfigValue(node.config, "operator") &&
        getStringConfigValue(node.config, "value")
        ? null
        : "Shart node uchun field, operator va value majburiy"
    default:
      return null
  }
}

function hasWorkflowCycle(nodes: WorkflowNodeInput[]): boolean {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]))
  const visiting = new Set<string>()
  const visited = new Set<string>()

  const visit = (nodeId: string): boolean => {
    if (visiting.has(nodeId)) return true
    if (visited.has(nodeId)) return false

    visiting.add(nodeId)
    const node = nodeMap.get(nodeId)
    if (node) {
      for (const nextNodeId of node.nextNodes) {
        if (visit(nextNodeId)) return true
      }
    }
    visiting.delete(nodeId)
    visited.add(nodeId)
    return false
  }

  return nodes.some((node) => visit(node.id))
}

function validateWorkflowNodes(nodes: WorkflowNodeInput[], requireComplete: boolean): string | null {
  if (requireComplete && nodes.length === 0) {
    return "Faol workflow uchun kamida bitta qadam bo'lishi kerak"
  }

  const ids = new Set<string>()
  for (const node of nodes) {
    if (ids.has(node.id)) {
      return "Workflow node IDlari takrorlanmasligi kerak"
    }
    ids.add(node.id)
  }

  for (const node of nodes) {
    if (node.nextNodes.some((nextNodeId) => !ids.has(nextNodeId))) {
      return "Workflow bog'lanishlarida mavjud bo'lmagan node ID bor"
    }
    if (node.nextNodes.includes(node.id)) {
      return "Workflow node o'ziga o'zi ulangan bo'lishi mumkin emas"
    }
    if (node.type !== "condition" && node.nextNodes.length > 1) {
      return "Oddiy workflow node faqat bitta keyingi qadamga ega bo'lishi mumkin"
    }
    if (node.type === "condition" && node.nextNodes.length > 2) {
      return "Shart node ko'pi bilan ikkita keyingi qadamga ega bo'lishi mumkin"
    }
    if (requireComplete && node.type === "condition" && node.nextNodes.length === 0) {
      return "Shart node uchun kamida bitta keyingi qadam tanlanishi kerak"
    }
    const configError = validateNodeConfiguration(node, requireComplete)
    if (configError) {
      return configError
    }
  }

  if (hasWorkflowCycle(nodes)) {
    return "Workflow grafigida cycle bo'lishi mumkin emas"
  }

  return null
}

async function ensureWorkflowPermission(
  auth: AuthenticatedContext,
  action: "view" | "create" | "edit" | "delete"
) {
  const allowed = await hasResourceActionForAuth(auth, "workflows", action)
  if (!allowed) {
    return forbidden(`Missing permission: workflows:${action}`)
  }
  return null
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const permissionError = await ensureWorkflowPermission(auth, "view")
  if (permissionError) return permissionError

  const url = new URL(req.url)
  const id = url.searchParams.get("id")

  if (id) {
    const workflow = await prisma.workflow.findFirst({
      where: { id, workspaceId: auth.workspace.id },
      include: {
        nodes: { orderBy: { createdAt: "asc" } },
        executions: {
          orderBy: { startedAt: "desc" },
          take: 10,
        },
      },
    })
    if (!workflow) return notFound("Workflow not found")
    return jsonSuccess({ workflow })
  }

  const workflows = await prisma.workflow.findMany({
    where: { workspaceId: auth.workspace.id },
    include: {
      nodes: true,
      _count: { select: { executions: true } },
    },
    orderBy: { updatedAt: "desc" },
  })

  return jsonSuccess({ workflows })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const permissionError = await ensureWorkflowPermission(auth, "create")
  if (permissionError) return permissionError

  const parsed = workflowCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
  }

  if (parsed.data.nodes?.length) {
    const nodeValidationError = validateWorkflowNodes(parsed.data.nodes, parsed.data.isActive)
    if (nodeValidationError) {
      return badRequest(nodeValidationError)
    }
  } else if (parsed.data.isActive) {
    return badRequest("Faol workflow uchun kamida bitta qadam bo'lishi kerak")
  }

  const workflow = await prisma.$transaction(async (tx) => {
    const newWorkflow = await tx.workflow.create({
      data: {
        workspaceId: auth.workspace.id,
        name: parsed.data.name,
        description: parsed.data.description,
        trigger: parsed.data.trigger as Prisma.InputJsonValue,
        isActive: parsed.data.isActive,
      },
    })

    if (parsed.data.nodes?.length) {
      await tx.workflowNode.createMany({
        data: parsed.data.nodes.map(node => ({
          id: node.id,
          workflowId: newWorkflow.id,
          type: node.type,
          config: node.config as Prisma.InputJsonValue,
          position: node.position as Prisma.InputJsonValue,
          nextNodes: node.nextNodes,
        })),
      })
    }

    return tx.workflow.findUnique({
      where: { id: newWorkflow.id },
      include: { nodes: true },
    })
  })

  return jsonSuccess({ workflow }, 201)
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const id = url.searchParams.get("id")
  const action = url.searchParams.get("action")

  if (!id) return badRequest("Workflow ID required")

  const permissionError = await ensureWorkflowPermission(auth, "edit")
  if (permissionError) return permissionError

  const existing = await prisma.workflow.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Workflow not found")

  if (action === "nodes") {
    const parsed = nodesUpdateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
    }

    const nodeValidationError = validateWorkflowNodes(parsed.data.nodes, existing.isActive)
    if (nodeValidationError) {
      return badRequest(nodeValidationError)
    }

    await prisma.$transaction(async (tx) => {
      await tx.workflowNode.deleteMany({ where: { workflowId: id } })

      if (parsed.data.nodes.length) {
        await tx.workflowNode.createMany({
          data: parsed.data.nodes.map(node => ({
            id: node.id,
            workflowId: id,
            type: node.type,
            config: node.config as Prisma.InputJsonValue,
            position: node.position as Prisma.InputJsonValue,
            nextNodes: node.nextNodes,
          })),
        })
      }
    })

    const workflow = await prisma.workflow.findUnique({
      where: { id },
      include: { nodes: true },
    })

    return jsonSuccess({ workflow })
  }

  const parsed = workflowUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten().fieldErrors)
  }

  if (parsed.data.isActive === true) {
    const existingNodes = await prisma.workflowNode.findMany({
      where: { workflowId: id },
      select: {
        id: true,
        type: true,
        config: true,
        position: true,
        nextNodes: true,
      },
      orderBy: { createdAt: "asc" },
    })

    const normalizedNodes: WorkflowNodeInput[] = existingNodes.map((node) => ({
      id: node.id,
      type: node.type as WorkflowNodeType,
      config: node.config as Record<string, WorkflowJsonValue>,
      position: node.position as { x: number; y: number },
      nextNodes: node.nextNodes,
    }))

    const nodeValidationError = validateWorkflowNodes(normalizedNodes, true)
    if (nodeValidationError) {
      return badRequest(nodeValidationError)
    }
  }

  const workflow = await prisma.workflow.update({
    where: { id },
    data: {
      name: parsed.data.name,
      description: parsed.data.description,
      trigger: parsed.data.trigger as Prisma.InputJsonValue,
      isActive: parsed.data.isActive,
    },
    include: { nodes: true },
  })

  return jsonSuccess({ workflow })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const id = url.searchParams.get("id")

  if (!id) return badRequest("Workflow ID required")

  const permissionError = await ensureWorkflowPermission(auth, "delete")
  if (permissionError) return permissionError

  const existing = await prisma.workflow.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Workflow not found")

  await prisma.workflow.delete({ where: { id } })
  return jsonSuccess({ success: true })
})
