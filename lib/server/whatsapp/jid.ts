/**
 * WhatsApp JID yordamchilari.
 *
 * Baileys v7 da 1:1 chatlar `@lid` (Linked ID) manzili bilan kelishi mumkin. LID —
 * telefon raqami EMAS, shuning uchun uning raqamli qismini `phone` sifatida saqlash
 * kontaktlarni noto'g'ri raqam bilan yaratadi va telefon bo'yicha dedup ni buzadi.
 * Telefon faqat `@s.whatsapp.net` (PN) JID dan olinadi — asosiy JID yoki Baileys
 * bergan muqobil JID (`remoteJidAlt` / `participantAlt`) dan.
 */

const PHONE_NUMBER_JID_SUFFIX = "@s.whatsapp.net"
const LID_JID_SUFFIX = "@lid"
const PHONE_DIGITS_PATTERN = /^\d{5,20}$/

export function isWhatsAppLidJid(jid: string | null | undefined): boolean {
  return typeof jid === "string" && jid.endsWith(LID_JID_SUFFIX)
}

/**
 * `998901234567@s.whatsapp.net` yoki `998901234567:12@s.whatsapp.net` → `+998901234567`
 * (CRM kontaktlari bilan bir xil E.164 ko'rinish). Boshqa har qanday JID (LID, guruh, broadcast) uchun `null`.
 */
export function getWhatsAppPhoneFromJid(jid: string | null | undefined): string | null {
  if (typeof jid !== "string") return null
  const trimmed = jid.trim()
  if (!trimmed.endsWith(PHONE_NUMBER_JID_SUFFIX)) return null

  const user = trimmed.slice(0, -PHONE_NUMBER_JID_SUFFIX.length)
  const withoutDevice = user.split(":")[0] ?? ""
  const withoutAgent = withoutDevice.split("_")[0] ?? ""
  return PHONE_DIGITS_PATTERN.test(withoutAgent) ? `+${withoutAgent}` : null
}

/** Birinchi topilgan PN JID dagi telefon raqami (LID lar e'tiborsiz qoldiriladi). */
export function resolveWhatsAppPhone(...jids: Array<string | null | undefined>): string | null {
  for (const jid of jids) {
    const phone = getWhatsAppPhoneFromJid(jid)
    if (phone) return phone
  }
  return null
}
