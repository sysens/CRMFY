import { NextRequest } from "next/server"
import { z } from "zod"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateUniversitiesCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"
import { describeCatalogValidationError, getCatalogInUseMessage } from "@/lib/server/university-catalog"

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
    return badRequest(
      describeCatalogValidationError(parsed.error),
      parsed.error.flatten() as Record<string, unknown>
    )
  }

  const faculty = await prisma.faculty.findFirst({
    where: {
      id: params?.facultyId,
      university: { workspaceId: auth.workspace.id, id: params?.id },
    },
  })
  if (!faculty) return notFound("Fakultet topilmadi")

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
    return badRequest("Bu nomdagi fakultet allaqachon mavjud")
  }

  let updated
  try {
    updated = await prisma.faculty.update({
      where: { id: params!.facultyId },
      data: { name: parsed.data.name },
    })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return badRequest("Bu nomdagi fakultet allaqachon mavjud")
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
  if (!faculty) return notFound("Fakultet topilmadi")

  if (faculty._count.programs > 0) {
    return badRequest("Bu fakultetga bog'langan dasturlar bor, avval dasturlarni ko'chiring yoki o'chiring")
  }

  const inUse = await getCatalogInUseMessage(prisma, auth.workspace.id, "Fakultetni", {
    facultyId: faculty.id,
  })
  if (inUse) return badRequest(inUse)

  await prisma.faculty.delete({
    where: { id: params!.facultyId },
  })
  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ success: true })
}, { requiredModule: "education" })
