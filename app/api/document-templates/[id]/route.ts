import { NextRequest } from "next/server"
import { z } from "zod"
import { DocumentCategory } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { jsonSuccess, badRequest, notFound } from "@/lib/server/responses"

const templateUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().optional().nullable(),
  isRequired: z.boolean().optional(),
  category: z.nativeEnum(DocumentCategory).optional(),
  order: z.number().int().optional(),
  isActive: z.boolean().optional(),
})

type Params = { id: string }

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  const template = await prisma.documentTemplate.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!template) return notFound("Template not found")
  return jsonSuccess({ template })
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  const parsed = templateUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const existing = await prisma.documentTemplate.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Template not found")

  const template = await prisma.documentTemplate.update({
    where: { id: params?.id },
    data: parsed.data,
  })

  return jsonSuccess({ template })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  const existing = await prisma.documentTemplate.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Template not found")

  await prisma.documentTemplate.update({
    where: { id: params?.id },
    data: { isActive: false },
  })

  return jsonSuccess({ success: true })
})
