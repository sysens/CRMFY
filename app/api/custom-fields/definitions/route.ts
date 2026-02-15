import { CustomFieldEntityType, CustomFieldType, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"

interface PrismaError extends Error {
  code?: string
}

const createSchema = z.object({
  entityType: z.nativeEnum(CustomFieldEntityType),
  key: z.string().regex(/^[a-zA-Z0-9_-]+$/).min(1),
  label: z.string().trim().min(1),
  type: z.nativeEnum(CustomFieldType),
  options: z.array(z.string()).optional(),
  required: z.boolean().optional(),
  order: z.number().int().optional(),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const url = new URL(req.url)
  const entityType = url.searchParams.get("entityType") as CustomFieldEntityType | null

  const where = {
    workspaceId: auth.workspace.id,
    ...(entityType ? { entityType } : {}),
  }

  const definitions = await prisma.customFieldDefinition.findMany({
    where,
    orderBy: [{ entityType: "asc" }, { order: "asc" }, { createdAt: "asc" }],
  })

  return NextResponse.json({ definitions })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const body = parsed.data
  if (
    (body.type === CustomFieldType.single_select || body.type === CustomFieldType.multi_select) &&
    (!body.options || body.options.length === 0)
  ) {
    return NextResponse.json({ error: "Options are required for select fields" }, { status: 400 })
  }

  try {
    const definition = await prisma.customFieldDefinition.create({
      data: {
        workspaceId: auth.workspace!.id,
        entityType: body.entityType,
        key: body.key,
        label: body.label,
        type: body.type,
        optionsJson:
          body.type === CustomFieldType.single_select || body.type === CustomFieldType.multi_select
            ? body.options
            : undefined,
        required: body.required ?? false,
        order: body.order ?? 0,
      },
    })

    return NextResponse.json({ definition })
  } catch (err) {
    const prismaError = err as PrismaError
    if (prismaError?.code === "P2002") {
      return NextResponse.json({ error: "Field key already exists" }, { status: 409 })
    }
    return NextResponse.json({ error: "Failed to create definition" }, { status: 500 })
  }
}
