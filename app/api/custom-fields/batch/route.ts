import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { CustomFieldEntityType } from "@prisma/client"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { upsertCustomFieldValues } from "@/lib/server/custom-fields"

const jsonValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.date(),
  z.array(z.string()),
  z.array(z.number()),
  z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  z.null(),
])

const batchSchema = z.object({
  entityType: z.enum(["deal", "contact", "lead"]),
  entityId: z.string().min(1),
  values: z.array(z.object({
    fieldId: z.string().min(1),
    value: jsonValueSchema,
  })),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = batchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { entityType, entityId, values } = parsed.data
  const workspaceId = auth.workspace.id

  if (values.length === 0) {
    return NextResponse.json({ success: true, count: 0 })
  }

  const entityTypeMap: Record<string, CustomFieldEntityType> = {
    deal: CustomFieldEntityType.deal,
    contact: CustomFieldEntityType.contact,
    lead: CustomFieldEntityType.lead,
  }

  try {
    await upsertCustomFieldValues({
      workspaceId,
      entityType: entityTypeMap[entityType],
      entityId,
      values,
    })

    return NextResponse.json({ success: true, count: values.length })
  } catch (err) {
    return NextResponse.json({ error: "Failed to save custom fields" }, { status: 500 })
  }
}
