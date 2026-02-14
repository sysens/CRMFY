import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"
import { invalidateUniversitiesCache } from "@/lib/server/cached-queries"

const universityUpdateSchema = z.object({
  name: z.string().min(2).max(200).optional(),
  country: z.string().optional(),
  city: z.string().min(2).max(100).optional(),
  website: z.string().url().optional().nullable(),
  logoUrl: z.string().url().optional().nullable(),
  description: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

type Params = { id: string }

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    return forbidden("Missing permission: universities:view")
  }

  const university = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
    include: {
      faculties: { orderBy: { name: "asc" } },
      programs: { orderBy: { name: "asc" } },
      _count: { select: { applications: true } },
    },
  })

  if (!university) return notFound("University not found")
  return jsonSuccess({ university })
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
    return forbidden("Missing permission: universities:edit")
  }

  const parsed = universityUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const workspaceId = auth.workspace.id
  const existing = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId },
  })
  if (!existing) return notFound("University not found")

  if (parsed.data.name && parsed.data.name !== existing.name) {
    const duplicate = await prisma.university.findUnique({
      where: { workspaceId_name: { workspaceId, name: parsed.data.name } },
    })
    if (duplicate) return badRequest("University with this name already exists")
  }

  const university = await prisma.university.update({
    where: { id: params?.id },
    data: parsed.data,
    include: { programs: true, faculties: true },
  })

  await invalidateUniversitiesCache(workspaceId)
  return jsonSuccess({ university })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "delete"))) {
    return forbidden("Missing permission: universities:delete")
  }

  const workspaceId = auth.workspace.id
  const university = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId },
    include: { _count: { select: { applications: true } } },
  })

  if (!university) return notFound("University not found")

  if (university._count.applications > 0) {
    return badRequest("Cannot delete university with existing applications")
  }

  await prisma.university.delete({ where: { id: params?.id } })
  await invalidateUniversitiesCache(workspaceId)

  return jsonSuccess({ success: true })
})
