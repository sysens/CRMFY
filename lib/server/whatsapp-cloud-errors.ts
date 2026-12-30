/** Meta error codes the operator can act on; the full text of Meta stays in the log. */
const REASONS: Record<number, string> = {
  10: "WhatsApp ruxsati yetarli emas. Sozlamalarda WhatsApp'ni qayta ulang",
  190: "WhatsApp kaliti eskirgan. Sozlamalarda WhatsApp'ni qayta ulang",
  131026: "Mijozga yetkazib bo'lmadi: raqamda WhatsApp yo'q yoki uning ilovasi eskirgan",
  131031: "WhatsApp Business akkaunti cheklangan. Meta Business Manager'da tekshiring",
  131042: "WhatsApp Business akkauntida to'lov muammosi bor. Meta Business Manager'da tekshiring",
  131047: "Mijoz oxirgi 24 soatda yozmagan, WhatsApp bunday mijozga oddiy xabar yuborishga ruxsat bermaydi. Mijoz yozgach qayta yuboring",
  131053: "WhatsApp faylni qabul qilmadi. Fayl turi yoki hajmini o'zgartirib yuboring",
}

export function describeWhatsAppCloudError(code: number | undefined): string | null {
  return (code !== undefined && REASONS[code]) || null
}
