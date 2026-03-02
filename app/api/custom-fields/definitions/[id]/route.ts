import { CustomFieldType, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"

interface CustomFieldUpdateData {
  label?: string
  required?: boolean
  order?: number
  optionsJson?: string[]
}

const updateSchema = z.object({
  label: z.string().min(1).optional(),
  required: z.boolean().optional(),
  order: z.number().int().optional(),
  options: z.array(z.string()).optional(),
})

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  const { id } = await params
  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const definition = await prisma.customFieldDefinition.findUnique({
    where: { id: id, workspaceId: auth.workspace.id },
  })
  if (!definition) return NextResponse.json({ error: "Not found" }, { status: 404 })

  if (
    parsed.data.options &&
    parsed.data.options.length > 0 &&
    !(definition.type === CustomFieldType.single_select || definition.type === CustomFieldType.multi_select)
  ) {
    return NextResponse.json({ error: "Options only valid for select fields" }, { status: 400 })
  }

  const updateData: CustomFieldUpdateData = {
    label: parsed.data.label ?? undefined,
    required: parsed.data.required ?? undefined,
    order: parsed.data.order ?? undefined,
  }

  if (parsed.data.options) {
    updateData.optionsJson = parsed.data.options
  }

  const updated = await prisma.customFieldDefinition.update({
    where: { id: id },
    data: updateData,
  })

  return NextResponse.json({ definition: updated })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  const { id } = await params
  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const definition = await prisma.customFieldDefinition.findUnique({
    where: { id: id, workspaceId: auth.workspace.id },
  })
  if (!definition) return NextResponse.json({ error: "Not found" }, { status: 404 })

  await prisma.$transaction([
    prisma.customFieldValue.deleteMany({ where: { fieldId: id } }),
    prisma.customFieldDefinition.delete({ where: { id: id } }),
  ])

  return NextResponse.json({ ok: true })
}
