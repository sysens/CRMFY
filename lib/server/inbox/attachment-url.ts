import { normalizePublicFileUrl } from "@/lib/server/storage"

/**
 * Chiquvchi xabar ilovasi (attachment) URL'ini tekshiradi.
 *
 * Ilova URL'i keyinchalik server tomonida (Baileys/GramJS/Meta) yuklab olinadi, shuning
 * uchun ixtiyoriy URL qabul qilish SSRF'ga olib keladi. Faqat bizning storage'ning
 * public domenidagi (R2_PUBLIC_DOMAIN) va joriy workspace'ning `uploads/{workspaceId}/`
 * prefiksidagi fayllar ruxsat etiladi (`/api/upload` aynan shu prefiksga yuklaydi).
 *
 * @returns normallashtirilgan xavfsiz URL yoki ruxsat etilmasa `null`.
 */
export function resolveAllowedOutboundAttachmentUrl(rawUrl: string, workspaceId: string): string | null {
  const publicDomain = process.env.R2_PUBLIC_DOMAIN?.trim().replace(/\/+$/, "")
  if (!publicDomain || !workspaceId) return null

  let publicBase: URL
  try {
    publicBase = new URL(publicDomain)
  } catch {
    return null
  }

  const normalized = normalizePublicFileUrl(rawUrl)
  if (!normalized) return null

  let parsed: URL
  try {
    parsed = new URL(normalized)
  } catch {
    return null
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null
  if (parsed.username || parsed.password) return null
  if (parsed.origin !== publicBase.origin) return null

  const basePath = publicBase.pathname.replace(/\/+$/, "")
  if (basePath && !parsed.pathname.startsWith(`${basePath}/`)) return null

  let key: string
  try {
    key = decodeURIComponent(parsed.pathname.slice(basePath.length)).replace(/^\/+/, "")
  } catch {
    return null
  }

  if (key.split("/").some((segment) => segment === ".." || segment === ".")) return null
  if (!key.startsWith(`uploads/${workspaceId}/`)) return null

  return parsed.toString()
}

export const TELEGRAM_FILE_TYPES = new Set(["image/webp", "application/x-tgsticker", "video_sticker", "animation"])

/**
 * Telegram'ning o'zidagi stiker yoki GIF (`tg://<akkaunt>/<fayl>`): yuklab olinmaydi, faqat shu
 * suhbatning akkaunti orqali yuborilishi mumkin.
 */
export function isTelegramFileOfAccount(
  attachment: { url: string; mediaType: string },
  channelAccountId: string
): boolean {
  const prefix = `tg://${channelAccountId}/`
  return (
    TELEGRAM_FILE_TYPES.has(attachment.mediaType) &&
    attachment.url.startsWith(prefix) &&
    /^\d+_-?\d+_[A-Za-z0-9+/=]+(_\d+)?$/.test(attachment.url.slice(prefix.length))
  )
}
