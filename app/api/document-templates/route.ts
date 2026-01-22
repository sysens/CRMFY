import { NextRequest } from "next/server"
import { z } from "zod"
import { DocumentCategory } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { jsonSuccess, badRequest } from "@/lib/server/responses"

const templateCreateSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().optional().nullable(),
  isRequired: z.boolean().default(true),
  category: z.nativeEnum(DocumentCategory).default(DocumentCategory.GENERAL),
  order: z.number().int().default(0),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const templates = await prisma.documentTemplate.findMany({
    where: { workspaceId: auth.workspace.id, isActive: true },
    orderBy: [{ category: "asc" }, { order: "asc" }],
  })
  return jsonSuccess({ templates })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const parsed = templateCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const template = await prisma.documentTemplate.create({
    data: {
      workspaceId: auth.workspace.id,
      ...parsed.data,
    },
  })

  return jsonSuccess({ template }, 201)
})
