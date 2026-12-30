import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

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
import { prisma } from "@/lib/server/db"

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
  entityType: z.nativeEnum(CustomFieldEntityType),
  entityId: z.string().min(1),
  serviceTypeKey: z.string().trim().min(1).optional(),
  values: z.array(z.object({
    fieldId: z.string().cuid(),
    value: jsonValueSchema,
  })),
})

interface CustomFieldDefinitionServiceTypeRow {
  serviceType: {
    key: string
  } | null
}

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
    return NextResponse.json({ error: "Yuborilgan ma'lumotlar noto'g'ri", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { entityType, entityId, values, serviceTypeKey } = parsed.data
  const workspaceId = auth.workspace.id

  if (values.length === 0) {
    return NextResponse.json({ success: true, count: 0 })
  }

  const access = await ensureCustomFieldEntityEditable(auth, entityType, entityId)
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }

  let resolvedServiceTypeKey = serviceTypeKey ?? GENERAL_SERVICE_TYPE_KEY
  if (!serviceTypeKey) {
    const definitions = (await prisma.customFieldDefinition.findMany({
      where: {
        workspaceId,
        entityType,
        id: { in: values.map((value) => value.fieldId) },
        deletedAt: null,
      },
      select: {
        serviceType: {
          select: {
            key: true,
          },
        },
      },
    })) as CustomFieldDefinitionServiceTypeRow[]

    const detectedKeys = Array.from(
      new Set(
        definitions
          .map((definition: CustomFieldDefinitionServiceTypeRow) => definition.serviceType?.key)
          .filter((key): key is string => Boolean(key))
      )
    )
    if (detectedKeys.length === 1) {
      resolvedServiceTypeKey = detectedKeys[0]
    } else if (detectedKeys.length > 1) {
      return NextResponse.json(
        { error: "Batch custom field save bitta xizmat yo'nalishi doirasida bo'lishi kerak" },
        { status: 400 }
      )
    }
  }

  try {
    await assertRequiredCustomFields({
      workspaceId,
      entityType,
      entityId,
      values,
      serviceTypeKey: resolvedServiceTypeKey,
    })

    await upsertCustomFieldValues({
      workspaceId,
      entityType,
      entityId,
      values,
      serviceTypeKey: resolvedServiceTypeKey,
    })

    return NextResponse.json({ success: true, count: values.length })
  } catch (err) {
    if (err instanceof CustomFieldValidationError) {
      return NextResponse.json({ error: getCustomFieldValidationMessage(err) }, { status: 400 })
    }
    throw err
  }
}
