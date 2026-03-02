import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"
import { invalidateUniversitiesCache, getCachedUniversities } from "@/lib/server/cached-queries"

const universityCreateSchema = z.object({
  name: z.string().min(2).max(200),
  country: z.string().default("Turkey"),
  city: z.string().default("Istanbul"),
  website: z.string().url().optional().nullable(),
  logoUrl: z.string().url().optional().nullable(),
  description: z.string().optional().nullable(),
})

const universityUpdateSchema = universityCreateSchema.partial()

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    return forbidden("Missing permission: universities:view")
  }

  const url = new URL(req.url)
  const includeInactive = url.searchParams.get("includeInactive") === "true"

  if (includeInactive) {
    const universities = await prisma.university.findMany({
      where: { workspaceId: auth.workspace.id },
      include: {
        faculties: { orderBy: { name: "asc" } },
        programs: { orderBy: { name: "asc" } },
        _count: { select: { applications: true } },
      },
      orderBy: { name: "asc" },
    })
    return jsonSuccess({ universities })
  }

  const universities = await getCachedUniversities(auth.workspace.id)
  return jsonSuccess({ universities })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "create"))) {
    return forbidden("Missing permission: universities:create")
  }

  const parsed = universityCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const { name, country, city, website, logoUrl, description } = parsed.data
  const workspaceId = auth.workspace.id

  const existing = await prisma.university.findUnique({
    where: { workspaceId_name: { workspaceId, name } },
  })
  if (existing) {
    return badRequest("University with this name already exists")
  }

  const university = await prisma.university.create({
    data: {
      workspaceId,
      name,
      country,
      city,
      website,
      logoUrl,
      description,
    },
    include: { programs: true, faculties: true },
  })

  await invalidateUniversitiesCache(workspaceId)
  return jsonSuccess({ university }, 201)
})
