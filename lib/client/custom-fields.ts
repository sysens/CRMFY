export type CustomFieldFormValue =
  | string
  | number
  | boolean
  | string[]
  | { url: string; text?: string }
  | null

export interface FrontendCustomFieldDefinition {
  id: string
  label: string
  type: string
  required?: boolean
  optionsJson?: string[] | null
}

export interface FrontendCustomFieldEntry {
  fieldId: string
  valueString: string | null
  valueNumber: unknown
  valueBool: boolean | null
  valueDate: string | Date | null
  valueJson: string[] | { url: string; text?: string } | null
}

export function generateCustomFieldKey(label: string) {
  return label
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    // Kirillcha nomlar ham kalit bo'la olsin; \p{Lm} — oʻ/gʻ dagi tutuq belgisi
    .replace(/[^\p{L}\p{N}_\s-]|\p{Lm}/gu, "")
    .replace(/[\s-]+/g, "_")
    .replace(/^_+|_+$/g, "")
}

export function parseCustomFieldFormValues(
  customFields: FrontendCustomFieldEntry[] | undefined
): Record<string, CustomFieldFormValue> {
  const values: Record<string, CustomFieldFormValue> = {}

  for (const field of customFields ?? []) {
    // Fayl maydonida valueString — faqat fayl nomi, havola valueJson ichida saqlanadi
    if (field.valueJson && !Array.isArray(field.valueJson)) {
      values[field.fieldId] = field.valueJson
      continue
    }
    if (field.valueString !== null) {
      values[field.fieldId] = field.valueString
      continue
    }
    if (field.valueNumber !== null) {
      values[field.fieldId] = Number(field.valueNumber)
      continue
    }
    if (field.valueBool !== null) {
      values[field.fieldId] = field.valueBool
      continue
    }
    if (field.valueDate !== null) {
      const dateValue =
        field.valueDate instanceof Date
          ? field.valueDate.toISOString()
          : String(field.valueDate)
      values[field.fieldId] = dateValue.split("T")[0]
      continue
    }
    if (field.valueJson !== null) {
      values[field.fieldId] = field.valueJson
    }
  }

  return values
}

export function hasFilledCustomFieldValue(value: CustomFieldFormValue | undefined) {
  if (value === null || value === undefined) return false
  if (typeof value === "string") return value.trim().length > 0
  if (typeof value === "number") return !Number.isNaN(value)
  if (typeof value === "boolean") return true
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === "object") {
    return typeof value.url === "string" && value.url.trim().length > 0
  }
  return false
}

export function getMissingRequiredCustomFields(
  definitions: FrontendCustomFieldDefinition[],
  values: Record<string, CustomFieldFormValue>
) {
  return definitions
    .filter((definition) => definition.required && !isUncheckedBoolean(definition, values))
    .filter((definition) => !hasFilledCustomFieldValue(values[definition.id]))
    .map((definition) => definition.label)
}

/** Belgilanmagan katakcha ekranda "Yo'q" deb turadi, demak javob berilgan: `false` */
function isUncheckedBoolean(
  definition: FrontendCustomFieldDefinition,
  values: Record<string, CustomFieldFormValue>
) {
  return definition.type === "boolean" && !hasFilledCustomFieldValue(values[definition.id])
}

export function buildCustomFieldPayload(
  values: Record<string, CustomFieldFormValue>,
  definitions: FrontendCustomFieldDefinition[]
) {
  const uncheckedRequired = definitions
    .filter((definition) => definition.required && isUncheckedBoolean(definition, values))
    .map((definition) => [definition.id, false] as const)

  return Object.entries<CustomFieldFormValue>({ ...values, ...Object.fromEntries(uncheckedRequired) })
    .filter(([, value]) => value !== undefined)
    .map(([fieldId, value]) => ({ fieldId, value }))
}
