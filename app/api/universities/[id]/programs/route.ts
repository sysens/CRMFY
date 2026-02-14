import { NextRequest } from "next/server"
import { z } from "zod"
import { ProgramDegree } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"
import { invalidateUniversitiesCache } from "@/lib/server/cached-queries"

const programCreateSchema = z.object({
  name: z.string().min(2).max(200),
  degree: z.nativeEnum(ProgramDegree),
  language: z.string().default("Turkish"),
  durationYears: z.number().int().min(1).max(10).default(4),
  tuitionFee: z.number().int().optional().nullable(),
  currency: z.string().default("USD"),
  description: z.string().optional().nullable(),
  requirements: z.string().optional().nullable(),
})

const programUpdateSchema = programCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
})

type Params = { id: string }

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    return forbidden("Missing permission: universities:view")
  }

  const university = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!university) return notFound("University not found")

  const programs = await prisma.program.findMany({
    where: { universityId: params?.id },
    orderBy: { name: "asc" },
  })

  return jsonSuccess({ programs })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "create"))) {
    return forbidden("Missing permission: universities:create")
  }

  const parsed = programCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const university = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!university) return notFound("University not found")

  const program = await prisma.program.create({
    data: {
      universityId: params?.id!,
      ...parsed.data,
    },
  })

  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ program }, 201)
})
