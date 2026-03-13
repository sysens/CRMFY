import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import {
  CustomFieldValidationError,
  assertRequiredCustomFields,
  ensureCustomFieldEntityEditable,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { GENERAL_SERVICE_TYPE_KEY } from "@/lib/service-types"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"

const upsertSchema = z.object({
  fieldId: z.string().cuid(),
  entityType: z.nativeEnum(CustomFieldEntityType),
  entityId: z.string().cuid(),
  serviceTypeKey: z.string().trim().min(1).optional(),
  value: z.unknown().optional(),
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

  const {
    fieldId,
    entityType,
    entityId,
    serviceTypeKey,
    value,
    valueString,
    valueNumber,
    valueBool,
    valueDate,
    valueJson,
  } = parsed.data

  const access = await ensureCustomFieldEntityEditable(auth, entityType, entityId)
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }

  let resolvedServiceTypeKey = serviceTypeKey ?? GENERAL_SERVICE_TYPE_KEY
  if (!serviceTypeKey) {
    const definition = await prisma.customFieldDefinition.findFirst({
      where: {
        id: fieldId,
        workspaceId: auth.workspace.id,
        entityType,
        deletedAt: null,
      },
      select: {
        serviceType: {
          select: {
            key: true,
          },
        },
      },
    })
    if (definition?.serviceType.key) {
      resolvedServiceTypeKey = definition.serviceType.key
    }
  }

  const normalizedValue = value ?? (
    valueString !== undefined ? valueString :
    valueNumber !== undefined ? valueNumber :
    valueBool !== undefined ? valueBool :
    valueDate !== undefined ? valueDate :
    valueJson !== undefined ? valueJson :
    null
  )

  try {
    await assertRequiredCustomFields({
      workspaceId: auth.workspace.id,
      entityType,
      entityId,
      serviceTypeKey: resolvedServiceTypeKey,
      values: [{ fieldId, value: normalizedValue }],
    })

    await upsertCustomFieldValues({
      workspaceId: auth.workspace.id,
      entityType,
      entityId,
      serviceTypeKey: resolvedServiceTypeKey,
      values: [{ fieldId, value: normalizedValue }],
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof CustomFieldValidationError) {
      return NextResponse.json({ error: getCustomFieldValidationMessage(error) }, { status: 400 })
    }
    throw error
  }
}
