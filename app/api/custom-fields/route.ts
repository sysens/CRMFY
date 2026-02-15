import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"

import { Prisma } from "@prisma/client"

const upsertSchema = z.object({
  fieldId: z.string().cuid(),
  entityType: z.enum(["deal", "contact"]),
  entityId: z.string().cuid(),
  valueString: z.string().nullable().optional(),
  valueNumber: z.number().nullable().optional(),
  valueBool: z.boolean().nullable().optional(),
  valueDate: z.string().nullable().optional(),
  valueJson: z.unknown().nullable().optional(),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = upsertSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { fieldId, entityType, entityId, valueString, valueNumber, valueBool, valueDate, valueJson } = parsed.data

  const field = await prisma.customFieldDefinition.findFirst({
    where: { id: fieldId, workspaceId: auth.workspace.id },
  })

  if (!field) {
    return NextResponse.json({ error: "Field not found" }, { status: 404 })
  }

  const existing = await prisma.customFieldValue.findFirst({
    where: {
      workspaceId: auth.workspace.id,
      fieldId,
      entityType,
      entityId,
    },
  })

  const data = {
    workspaceId: auth.workspace.id,
    fieldId,
    entityType,
    entityId,
    valueString: valueString ?? null,
    valueNumber: valueNumber ?? null,
    valueBool: valueBool ?? null,
    valueDate: valueDate ? new Date(valueDate) : null,
    valueJson: (valueJson as Prisma.InputJsonValue) ?? null,
  }

  let cfValue
  if (existing) {
    cfValue = await prisma.customFieldValue.update({
      where: { id: existing.id },
      data,
    })
  } else {
    cfValue = await prisma.customFieldValue.create({ data })
  }

  return NextResponse.json({ customFieldValue: cfValue })
}
