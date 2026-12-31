/** Formada bo'sh ko'rinadigan qiymatlar (null, "", false, []) bir xil hisoblanadi */
function toComparable(value: unknown): string {
  if (value === null || value === undefined || value === false) return ""
  if (Array.isArray(value) && value.length === 0) return ""
  return typeof value === "object" ? JSON.stringify(value) : String(value).trim()
}

/** Forma ochilgandagi qiymatlardan farq qiladigan maydonlar: qolganlari yuborilmaydi, hamkasb o'zgartirgani ustidan yozilmasin */
export function pickChanged<T extends Record<string, unknown>>(
  initial: Record<string, unknown>,
  current: T
): Partial<T> {
  return Object.fromEntries(
    Object.entries(current).filter(([key, value]) => toComparable(value) !== toComparable(initial[key]))
  ) as Partial<T>
}
