import { CustomFieldEntityType, CustomFieldType, Prisma } from "@prisma/client"

import { prisma } from "./db"

export type CustomFieldValueInput = {
  fieldId: string
  value: unknown
}

function coerceValue(def: { type: CustomFieldType; optionsJson: unknown }, raw: unknown) {
  switch (def.type) {
    case CustomFieldType.text:
    case CustomFieldType.email:
    case CustomFieldType.phone:
    case CustomFieldType.single_select: {
      if (raw == null) return null
      const str = String(raw)
      if (!str.length) return null
      if (def.type === CustomFieldType.single_select && Array.isArray(def.optionsJson)) {
        if (!(def.optionsJson as string[]).includes(str)) {
          throw new Error("invalid_option")
        }
      }
      return { valueString: str }
    }
    case CustomFieldType.number: {
      if (raw == null || raw === "") return null
      const num = typeof raw === "number" ? raw : Number(raw)
      if (Number.isNaN(num)) throw new Error("invalid_number")
      return { valueNumber: new Prisma.Decimal(num) }
    }
    case CustomFieldType.boolean: {
      if (raw == null || raw === "") return null
      return { valueBool: Boolean(raw) }
    }
    case CustomFieldType.date: {
      if (raw == null || raw === "") return null
      const d = new Date(raw as string | number | Date)
      if (Number.isNaN(d.getTime())) throw new Error("invalid_date")
      return { valueDate: d }
    }
    case CustomFieldType.multi_select: {
      if (raw == null) return null
      const arr = Array.isArray(raw) ? raw : [raw]
      const values = arr.map((v) => String(v))
      if (Array.isArray(def.optionsJson)) {
        for (const v of values) {
          if (!(def.optionsJson as string[]).includes(v)) throw new Error("invalid_option")
        }
      }
      return { valueJson: values }
    }
    case CustomFieldType.file: {
      if (raw == null) return null
      if (typeof raw === "string") return { valueString: raw }
      if (typeof raw === "object" && raw !== null) {
        const rawObj = raw as Record<string, unknown>
        const res: Record<string, unknown> = { valueJson: rawObj }
        if (typeof rawObj.text === 'string') {
          res.valueString = rawObj.text
        }
        return res
      }
      return null
    }
    default:
      return null
  }
}

export async function upsertCustomFieldValues(params: {
  workspaceId: string
  entityType: CustomFieldEntityType
  entityId: string
  values: CustomFieldValueInput[]
}) {
  const { workspaceId, entityType, entityId, values } = params
  if (!values || values.length === 0) return

  const fieldIds = values.map((v) => v.fieldId)
  const defs = await prisma.customFieldDefinition.findMany({
    where: { workspaceId, entityType, id: { in: fieldIds } },
  })

  const defMap = new Map(defs.map((d) => [d.id, d]))
  for (const v of values) {
    if (!defMap.has(v.fieldId)) {
      throw new Error("field_not_found")
    }
  }

  const createRows = [] as Prisma.CustomFieldValueCreateManyInput[]
  for (const input of values) {
    const def = defMap.get(input.fieldId)!
    const coerced = coerceValue(def, input.value)
    if (!coerced) continue
    createRows.push({
      workspaceId,
      entityType,
      entityId,
      fieldId: input.fieldId,
      ...coerced,
    })
  }

  await prisma.$transaction([
    prisma.customFieldValue.deleteMany({
      where: { workspaceId, entityType, entityId, fieldId: { in: fieldIds } },
    }),
    ...(createRows.length
      ? [prisma.customFieldValue.createMany({ data: createRows })]
      : []),
  ])
}
