import { NextRequest } from "next/server"
import { z } from "zod"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateUniversitiesCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"

const facultyUpdateSchema = z.object({
  name: z.string().trim().min(2).max(200),
})

type Params = { id: string; facultyId: string }

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
    return forbidden("Missing permission: universities:edit")
  }

  const parsed = facultyUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const faculty = await prisma.faculty.findFirst({
    where: {
      id: params?.facultyId,
      university: { workspaceId: auth.workspace.id, id: params?.id },
    },
  })
  if (!faculty) return notFound("Faculty not found")

  const duplicateFaculty = await prisma.faculty.findFirst({
    where: {
      workspaceId: auth.workspace.id,
      universityId: params!.id,
      id: { not: params!.facultyId },
      name: {
        equals: parsed.data.name,
        mode: "insensitive",
      },
    },
    select: { id: true },
  })
  if (duplicateFaculty) {
    return badRequest("Faculty with this name already exists")
  }

  let updated
  try {
    updated = await prisma.faculty.update({
      where: { id: params!.facultyId },
      data: { name: parsed.data.name },
    })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return badRequest("Faculty with this name already exists")
    }
    throw error
  }
  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ faculty: updated })
}, { requiredModule: "education" })

export const DELETE = withAuth(async (_req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "delete"))) {
    return forbidden("Missing permission: universities:delete")
  }

  const faculty = await prisma.faculty.findFirst({
    where: {
      id: params?.facultyId,
      university: { workspaceId: auth.workspace.id, id: params?.id },
    },
    include: {
      _count: {
        select: {
          programs: true,
        },
      },
    },
  })
  if (!faculty) return notFound("Faculty not found")

  if (faculty._count.programs > 0) {
    return badRequest("Bu fakultetga bog'langan dasturlar bor, avval dasturlarni ko'chiring yoki o'chiring")
  }

  await prisma.faculty.delete({
    where: { id: params!.facultyId },
  })
  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ success: true })
}, { requiredModule: "education" })
