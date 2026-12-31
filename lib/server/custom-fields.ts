import { Prisma } from "@prisma/client"
import {
  Decimal,
  JsonNull,
  type InputJsonValue,
} from "@prisma/client/runtime/client"
import {
  CustomFieldEntityType,
  CustomFieldType,
  type CustomFieldEntityType as SharedCustomFieldEntityType,
  type CustomFieldType as SharedCustomFieldType,
} from "@/lib/shared/prisma-enums"

import { normalizeNumberInput } from "@/lib/currency"
import { GENERAL_SERVICE_TYPE_KEY } from "@/lib/service-types"

import type { AuthContext } from "./auth"
import { prisma } from "./db"
import type { TransactionClient } from "./db/transaction-client"
import { canAccessEntity, hasResourceActionForAuth } from "./permissions"
import { ensureDefaultServiceTypes, getServiceTypeByKey } from "./service-types"

type DbClient = Prisma.TransactionClient | typeof prisma
const JSON_NULL = JsonNull as unknown as InputJsonValue

export type CustomFieldValueInput = {
  fieldId: string
  value: unknown
}

interface CustomFieldDefinitionRow {
  id: string
  label: string
  type: SharedCustomFieldType
  optionsJson: unknown
  required: boolean
  serviceType: {
    id: string
    workspaceId: string
    key: string
    name: string
  } | null
}

export class CustomFieldValidationError extends Error {
  code: string
  fieldId?: string
  fieldLabel?: string

  constructor(code: string, fieldId?: string, fieldLabel?: string) {
    super(code)
    this.name = "CustomFieldValidationError"
    this.code = code
    this.fieldId = fieldId
    this.fieldLabel = fieldLabel
  }
}

export function normalizeCustomFieldOptions(options: string[] | null | undefined) {
  if (!options) return []
  return Array.from(
    new Set(
      options
        .map((option) => option.trim())
        .filter(Boolean)
    )
  )
}

export function isFilledCustomFieldValue(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === "string") return value.trim().length > 0
  if (typeof value === "number") return !Number.isNaN(value)
  if (typeof value === "boolean") return true
  if (value instanceof Date) return !Number.isNaN(value.getTime())
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === "object") {
    if ("url" in (value as Record<string, unknown>)) {
      const url = (value as Record<string, unknown>).url
      return typeof url === "string" && url.trim().length > 0
    }
    return Object.keys(value as Record<string, unknown>).length > 0
  }
  return false
}

function asFieldError(def: { id: string; label: string }, code: string) {
  return new CustomFieldValidationError(code, def.id, def.label)
}

function coerceValue(
  def: { id: string; label: string; type: SharedCustomFieldType; optionsJson: unknown },
  raw: unknown
) {
  switch (def.type) {
    case CustomFieldType.text:
    case CustomFieldType.email:
    case CustomFieldType.phone:
    case CustomFieldType.single_select: {
      if (!isFilledCustomFieldValue(raw)) return null
      const str = String(raw).trim()
      if (!str) return null
      if (def.type === CustomFieldType.single_select && Array.isArray(def.optionsJson)) {
        const options = normalizeCustomFieldOptions(def.optionsJson as string[])
        if (!options.includes(str)) {
          throw asFieldError(def, "invalid_option")
        }
      }
      return { valueString: str }
    }
    case CustomFieldType.number: {
      if (!isFilledCustomFieldValue(raw)) return null
      const num = Number(typeof raw === "string" ? normalizeNumberInput(raw) : raw)
      if (Number.isNaN(num)) {
        throw asFieldError(def, "invalid_number")
      }
      // Ustun Decimal(18, 4): kattaroq son bazada xato berib, 500 qaytarardi
      if (Math.abs(num) >= 1e14) {
        throw asFieldError(def, "number_too_large")
      }
      return { valueNumber: new Decimal(num) }
    }
    case CustomFieldType.boolean: {
      if (raw === null || raw === undefined || raw === "") return null
      if (typeof raw === "string") {
        const normalized = raw.trim().toLowerCase()
        if (["true", "1", "yes", "ha"].includes(normalized)) return { valueBool: true }
        if (["false", "0", "no", "yo'q", "yoq"].includes(normalized)) return { valueBool: false }
      }
      return { valueBool: Boolean(raw) }
    }
    case CustomFieldType.date: {
      if (!isFilledCustomFieldValue(raw)) return null
      const date = new Date(raw as string | number | Date)
      if (Number.isNaN(date.getTime())) {
        throw asFieldError(def, "invalid_date")
      }
      return { valueDate: date }
    }
    case CustomFieldType.multi_select: {
      if (!isFilledCustomFieldValue(raw)) return null
      const values = Array.from(
        new Set(
          (Array.isArray(raw) ? raw : [raw])
            .map((value) => String(value).trim())
            .filter(Boolean)
        )
      )
      if (values.length === 0) return null
      if (Array.isArray(def.optionsJson)) {
        const options = normalizeCustomFieldOptions(def.optionsJson as string[])
        for (const value of values) {
          if (!options.includes(value)) {
            throw asFieldError(def, "invalid_option")
          }
        }
      }
      return { valueJson: values }
    }
    case CustomFieldType.file: {
      if (!isFilledCustomFieldValue(raw)) return null
      if (typeof raw === "string") {
        return { valueString: raw.trim() || null }
      }
      if (typeof raw === "object" && raw !== null) {
        const fileValue = raw as Record<string, unknown>
        if (typeof fileValue.url !== "string" || !fileValue.url.trim()) {
          throw asFieldError(def, "invalid_file")
        }
        const result: Record<string, unknown> = {
          valueJson: {
            url: fileValue.url.trim(),
            ...(typeof fileValue.text === "string" && fileValue.text.trim()
              ? { text: fileValue.text.trim() }
              : {}),
          },
        }
        if (typeof fileValue.text === "string" && fileValue.text.trim()) {
          result.valueString = fileValue.text.trim()
        }
        return result as {
          valueString?: string
          valueJson: InputJsonValue
        }
      }
      throw asFieldError(def, "invalid_file")
    }
    default:
      return null
  }
}

export async function getCustomFieldDefinitionsForService(params: {
  workspaceId: string
  entityType: SharedCustomFieldEntityType
  serviceTypeKey?: string
  db?: DbClient
}): Promise<CustomFieldDefinitionRow[]> {
  const {
    workspaceId,
    entityType,
    serviceTypeKey = GENERAL_SERVICE_TYPE_KEY,
    db = prisma,
  } = params

  await ensureDefaultServiceTypes(workspaceId, db)
  const serviceType = await getServiceTypeByKey(workspaceId, serviceTypeKey, db)
  if (!serviceType) {
    return []
  }

  return (await db.customFieldDefinition.findMany({
    where: {
      workspaceId,
      entityType,
      serviceTypeId: serviceType.id,
      deletedAt: null,
    },
    include: {
      serviceType: true,
    },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
  })) as CustomFieldDefinitionRow[]
}

/** Ochiq-oydin xato email va telefon (x@y.z emas; 7 raqamdan kam yoki harfli). Bo'sh qiymat xato emas. */
function getContactFormatError(type: SharedCustomFieldType, raw: unknown): "invalid_email" | "invalid_phone" | null {
  if (!isFilledCustomFieldValue(raw)) return null
  const value = String(raw).trim()
  if (type === CustomFieldType.email) {
    return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(value) ? null : "invalid_email"
  }
  if (type === CustomFieldType.phone) {
    return /\p{L}/u.test(value) || value.replace(/\D/g, "").length < 7 ? "invalid_phone" : null
  }
  return null
}

/**
 * Xodim saqlayotgan custom field'larni tekshiradi: majburiy maydonlar hamda email va telefon ko'rinishi.
 * Veb-forma va webhook bu tekshiruvdan o'tmaydi: noto'g'ri telefon tufayli mijoz javobi yo'qolmasin.
 *
 *  - Email/telefon: saqlangan qiymatdan farq qilmasa xato bo'lsa ham o'tadi, boshqa
 *    maydonlarni saqlashga to'sqinlik qilmaydi.
 *  - Yaratishda (`entityId` yo'q yoki `mode: "create"`): barcha majburiy maydonlar
 *    to'ldirilgan bo'lishi shart.
 *  - Mavjud yozuvni tahrirlashda (`entityId` berilgan): faqat SO'ROVDA kelgan majburiy
 *    maydonlar tekshiriladi (ularni bo'shatib bo'lmaydi). Keyinroq qo'shilgan majburiy
 *    maydon eski yozuvlarning boshqa maydonlarini saqlashni bloklamaydi.
 */
export async function assertRequiredCustomFields(params: {
  workspaceId: string
  entityType: SharedCustomFieldEntityType
  values: CustomFieldValueInput[]
  serviceTypeKey?: string
  entityId?: string
  mode?: "create" | "update"
  db?: DbClient
}) {
  const {
    workspaceId,
    entityType,
    values,
    serviceTypeKey = GENERAL_SERVICE_TYPE_KEY,
    entityId,
    db = prisma,
  } = params
  const mode = params.mode ?? (entityId ? "update" : "create")

  const definitions: CustomFieldDefinitionRow[] = await getCustomFieldDefinitionsForService({
    workspaceId,
    entityType,
    serviceTypeKey,
    db,
  })

  if (definitions.length === 0) return

  const inputValueMap = new Map<string, unknown>(
    values.map((value: CustomFieldValueInput) => [value.fieldId, value.value])
  )

  for (const definition of definitions) {
    if (!definition.required) continue
    const isProvided = inputValueMap.has(definition.id)
    if (mode === "update" && !isProvided) continue

    if (!isFilledCustomFieldValue(inputValueMap.get(definition.id))) {
      throw new CustomFieldValidationError(
        "required_field_missing",
        definition.id,
        definition.label
      )
    }
  }

  const malformed = definitions.flatMap((definition) => {
    const code = getContactFormatError(definition.type, inputValueMap.get(definition.id))
    return code ? [{ definition, code }] : []
  })
  if (malformed.length === 0) return

  const stored = entityId
    ? await db.customFieldValue.findMany({
        where: { workspaceId, entityType, entityId, fieldId: { in: malformed.map(({ definition }) => definition.id) } },
        select: { fieldId: true, valueString: true },
      })
    : []
  const storedValues = new Map(stored.map((row) => [row.fieldId, row.valueString]))
  for (const { definition, code } of malformed) {
    if (storedValues.get(definition.id) !== String(inputValueMap.get(definition.id)).trim()) {
      throw asFieldError(definition, code)
    }
  }
}

async function persistCustomFieldValues(
  db: DbClient,
  workspaceId: string,
  entityType: SharedCustomFieldEntityType,
  entityId: string,
  values: CustomFieldValueInput[],
  serviceTypeKey?: string
) {
  const dedupedValues = Array.from(
    new Map<string, CustomFieldValueInput>(
      values.map((value: CustomFieldValueInput) => [value.fieldId, value])
    ).values()
  )
  const fieldIds = dedupedValues.map((value: CustomFieldValueInput) => value.fieldId)
  let serviceTypeId: string | undefined

  if (serviceTypeKey) {
    await ensureDefaultServiceTypes(workspaceId, db)
    const serviceType = await getServiceTypeByKey(workspaceId, serviceTypeKey, db)
    if (!serviceType) {
      throw new CustomFieldValidationError("field_not_found")
    }
    serviceTypeId = serviceType.id
  }

  const definitions = (await db.customFieldDefinition.findMany({
    where: {
      workspaceId,
      entityType,
      id: { in: fieldIds },
      ...(serviceTypeId ? { serviceTypeId } : {}),
      deletedAt: null,
    },
    select: {
      id: true,
      label: true,
      type: true,
      optionsJson: true,
      required: true,
    },
  })) as CustomFieldDefinitionRow[]

  const definitionMap = new Map<string, CustomFieldDefinitionRow>(
    definitions.map((definition: CustomFieldDefinitionRow) => [definition.id, definition])
  )
  for (const value of dedupedValues) {
    if (!definitionMap.has(value.fieldId)) {
      throw new CustomFieldValidationError("field_not_found", value.fieldId)
    }
  }

  const upsertRows: Array<{
    fieldId: string
    valueString?: string | null
    valueNumber?: Decimal | null
    valueBool?: boolean | null
    valueDate?: Date | null
    valueJson?: InputJsonValue | null
  }> = []
  const deleteFieldIds: string[] = []

  for (const input of dedupedValues) {
    const definition = definitionMap.get(input.fieldId)!
    const coerced = coerceValue(definition, input.value)

    if (!coerced) {
      if (definition.required) {
        throw new CustomFieldValidationError(
          "required_field_missing",
          definition.id,
          definition.label
        )
      }
      deleteFieldIds.push(input.fieldId)
      continue
    }

    upsertRows.push({
      fieldId: input.fieldId,
      ...coerced,
    })
  }

  if (deleteFieldIds.length > 0) {
    await db.customFieldValue.deleteMany({
      where: {
        workspaceId,
        entityType,
        entityId,
        fieldId: { in: deleteFieldIds },
      },
    })
  }

  for (const row of upsertRows) {
    const normalizedJsonValue =
      row.valueJson === undefined
        ? undefined
        : row.valueJson === null
          ? JSON_NULL
          : row.valueJson

    await db.customFieldValue.upsert({
      where: {
        workspaceId_entityType_entityId_fieldId: {
          workspaceId,
          entityType,
          entityId,
          fieldId: row.fieldId,
        },
      },
      update: {
        valueString: row.valueString ?? null,
        valueNumber: row.valueNumber ?? null,
        valueBool: row.valueBool ?? null,
        valueDate: row.valueDate ?? null,
        valueJson: normalizedJsonValue,
      },
      create: {
        workspaceId,
        entityType,
        entityId,
        fieldId: row.fieldId,
        valueString: row.valueString ?? null,
        valueNumber: row.valueNumber ?? null,
        valueBool: row.valueBool ?? null,
        valueDate: row.valueDate ?? null,
        valueJson: normalizedJsonValue,
      },
    })
  }
}

export async function upsertCustomFieldValues(params: {
  workspaceId: string
  entityType: SharedCustomFieldEntityType
  entityId: string
  values: CustomFieldValueInput[]
  serviceTypeKey?: string
  db?: DbClient
}) {
  const {
    workspaceId,
    entityType,
    entityId,
    values,
    serviceTypeKey,
    db = prisma,
  } = params
  if (!values || values.length === 0) return

  if (db === prisma) {
    await prisma.$transaction(async (tx: TransactionClient) => {
      await persistCustomFieldValues(tx, workspaceId, entityType, entityId, values, serviceTypeKey)
    })
    return
  }

  await persistCustomFieldValues(db, workspaceId, entityType, entityId, values, serviceTypeKey)
}

export async function findInUseRemovedSelectOptions(params: {
  fieldId: string
  nextOptions: string[]
  db?: DbClient
}) {
  const { fieldId, nextOptions, db = prisma } = params
  const allowedOptions = new Set(normalizeCustomFieldOptions(nextOptions))
  const values = await db.customFieldValue.findMany({
    where: { fieldId },
    select: {
      valueString: true,
      valueJson: true,
    },
  })

  const removedOptions = new Set<string>()

  for (const value of values) {
    if (typeof value.valueString === "string" && value.valueString && !allowedOptions.has(value.valueString)) {
      removedOptions.add(value.valueString)
    }

    if (Array.isArray(value.valueJson)) {
      for (const option of value.valueJson) {
        if (typeof option === "string" && option && !allowedOptions.has(option)) {
          removedOptions.add(option)
        }
      }
    }
  }

  return Array.from(removedOptions).sort((left, right) => left.localeCompare(right))
}

export async function ensureCustomFieldEntityEditable(
  auth: AuthContext,
  entityType: SharedCustomFieldEntityType,
  entityId: string
) {
  if (!auth.workspace || !auth.membership) {
    return { ok: false as const, status: 401, error: "Unauthorized" }
  }

  switch (entityType) {
    case CustomFieldEntityType.contact: {
      if (!(await hasResourceActionForAuth(auth, "contacts", "edit"))) {
        return { ok: false as const, status: 403, error: "Missing permission: contacts:edit" }
      }

      const contact = await prisma.contact.findFirst({
        where: {
          id: entityId,
          workspaceId: auth.workspace.id,
          deletedAt: null,
        },
        select: { id: true, ownerId: true },
      })
      if (!contact) {
        return { ok: false as const, status: 404, error: "Contact not found" }
      }
      if (!(await canAccessEntity(auth, contact, "contacts:edit_all"))) {
        return { ok: false as const, status: 403, error: "No permission to edit this contact" }
      }
      return { ok: true as const }
    }
    case CustomFieldEntityType.deal: {
      if (!(await hasResourceActionForAuth(auth, "deals", "edit"))) {
        return { ok: false as const, status: 403, error: "Missing permission: deals:edit" }
      }

      const deal = await prisma.deal.findFirst({
        where: {
          id: entityId,
          workspaceId: auth.workspace.id,
          deletedAt: null,
        },
        select: { id: true, ownerId: true },
      })
      if (!deal) {
        return { ok: false as const, status: 404, error: "Deal not found" }
      }
      if (!(await canAccessEntity(auth, deal, "deals:edit_all"))) {
        return { ok: false as const, status: 403, error: "No permission to edit this deal" }
      }
      return { ok: true as const }
    }
    case CustomFieldEntityType.lead: {
      if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
        return { ok: false as const, status: 403, error: "Missing permission: leads:edit" }
      }

      const lead = await prisma.lead.findFirst({
        where: {
          id: entityId,
          workspaceId: auth.workspace.id,
          deletedAt: null,
        },
        select: { id: true, ownerId: true },
      })
      if (!lead) {
        return { ok: false as const, status: 404, error: "Lead not found" }
      }
      if (!(await canAccessEntity(auth, lead, "leads:edit_all"))) {
        return { ok: false as const, status: 403, error: "No permission to edit this lead" }
      }
      return { ok: true as const }
    }
    case CustomFieldEntityType.university: {
      if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
        return { ok: false as const, status: 403, error: "Missing permission: universities:edit" }
      }

      const university = await prisma.university.findFirst({
        where: {
          id: entityId,
          workspaceId: auth.workspace.id,
        },
        select: { id: true },
      })
      if (!university) {
        return { ok: false as const, status: 404, error: "University not found" }
      }
      return { ok: true as const }
    }
    default:
      return { ok: false as const, status: 400, error: "Unsupported entity type" }
  }
}

export function getCustomFieldValidationMessage(error: unknown) {
  if (!(error instanceof CustomFieldValidationError)) {
    return "Custom field validation failed"
  }

  switch (error.code) {
    case "required_field_missing":
      return error.fieldLabel
        ? `"${error.fieldLabel}" maydoni majburiy`
        : "Majburiy custom field to'ldirilmagan"
    case "invalid_option":
      return error.fieldLabel
        ? `"${error.fieldLabel}" uchun noto'g'ri variant tanlandi`
        : "Tanlangan variant noto'g'ri"
    case "invalid_number":
      return error.fieldLabel
        ? `"${error.fieldLabel}" uchun raqam noto'g'ri`
        : "Raqam qiymati noto'g'ri"
    case "number_too_large":
      return `"${error.fieldLabel}" uchun raqam juda uzun (ko'pi bilan 14 xona). Karta yoki hisob raqami uchun matn turidagi maydon oching`
    case "invalid_email":
      return `"${error.fieldLabel}" uchun email noto'g'ri. Masalan: ism@example.com`
    case "invalid_phone":
      return `"${error.fieldLabel}" uchun telefon raqami noto'g'ri: kamida 7 ta raqam, harflarsiz`
    case "invalid_date":
      return error.fieldLabel
        ? `"${error.fieldLabel}" uchun sana noto'g'ri`
        : "Sana qiymati noto'g'ri"
    case "invalid_file":
      return error.fieldLabel
        ? `"${error.fieldLabel}" uchun fayl noto'g'ri`
        : "Fayl qiymati noto'g'ri"
    case "field_not_found":
      return "Custom field topilmadi"
    default:
      return "Custom field validation failed"
  }
}
