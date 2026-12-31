/** Tayyor javob chegaralari: forma va server bir xil tekshiradi. 4096 — Telegram xabarining eng katta uzunligi */
export const INBOX_TEMPLATE_LIMITS = { name: 100, shortcut: 32, body: 4096 } as const

const FIELD_LABELS = { name: "Nomi", shortcut: "Qisqartma", body: "Matn" } as const

/** Chegaradan oshgan birinchi maydon haqidagi matn; hammasi joyida bo'lsa — null */
export function inboxTemplateLimitError(
  template: Partial<Record<keyof typeof INBOX_TEMPLATE_LIMITS, string | null>>
): string | null {
  for (const field of ["name", "shortcut", "body"] as const) {
    const limit = INBOX_TEMPLATE_LIMITS[field]
    if ((template[field]?.length ?? 0) > limit) return `${FIELD_LABELS[field]} ${limit} ta belgidan oshmasin`
  }
  return null
}
