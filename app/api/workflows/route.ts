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
    type: z.string().min(1).max(80),
    config: workflowJsonObjectSchema.optional(),
  }),
  nodes: z.array(z.object({
    id: z.string().min(1).max(120),
    type: z.string().min(1).max(80),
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
    type: z.string().min(1).max(80),
    config: workflowJsonObjectSchema.optional(),
  }).optional(),
  isActive: z.boolean().optional(),
})

const nodesUpdateSchema = z.object({
  nodes: z.array(z.object({
    id: z.string().min(1).max(120),
    type: z.string().min(1).max(80),
    config: workflowJsonObjectSchema,
    position: z.object({ x: z.number().finite(), y: z.number().finite() }),
    nextNodes: z.array(z.string().min(1).max(120)).max(20).default([]),
  })).max(50),
})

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
