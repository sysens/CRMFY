import { NextRequest } from "next/server"
import { z } from "zod"
import { ProgramDegree } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"
import { invalidateUniversitiesCache } from "@/lib/server/cached-queries"

const programUpdateSchema = z.object({
  name: z.string().min(2).max(200).optional(),
  facultyId: z.string().cuid().optional().nullable(),
  degree: z.nativeEnum(ProgramDegree).optional(),
  language: z.string().optional(),
  durationYears: z.number().int().min(1).max(10).optional(),
  tuitionFee: z.number().int().optional().nullable(),
  currency: z.string().optional(),
  description: z.string().optional().nullable(),
  requirements: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

type Params = { id: string; programId: string }

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
    return forbidden("Missing permission: universities:edit")
  }

  const parsed = programUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const program = await prisma.program.findFirst({
    where: {
      id: params?.programId,
      university: { workspaceId: auth.workspace.id, id: params?.id },
    },
  })
  if (!program) return notFound("Program not found")

  if (parsed.data.facultyId) {
    const faculty = await prisma.faculty.findFirst({
      where: {
        id: parsed.data.facultyId,
        universityId: params?.id,
      },
      select: { id: true },
    })
    if (!faculty) {
      return badRequest("Faculty not found")
    }
  }

  const updated = await prisma.program.update({
    where: { id: params!.programId },
    data: parsed.data,
  })

  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ program: updated })
})

export const DELETE = withAuth(async (_req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "delete"))) {
    return forbidden("Missing permission: universities:delete")
  }

  const program = await prisma.program.findFirst({
    where: {
      id: params?.programId,
      university: { workspaceId: auth.workspace.id, id: params?.id },
    },
    include: { _count: { select: { applications: true } } },
  })
  if (!program) return notFound("Program not found")

  if (program._count.applications > 0) {
    return badRequest("Cannot delete program with existing applications")
  }

  await prisma.program.delete({ where: { id: params!.programId } })
  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ success: true })
})
