/**
 * Ba'zi tarmoqlar brauzerning fayl domeniga ulanishini uzadi (Cloudflare'ning shifrlangan ClientHello'si),
 * shuning uchun ombordagi faylni brauzer saytning o'zidan oladi. Boshqa manzillar o'zgarmaydi.
 */
export function siteFileUrl(url: string): string
export function siteFileUrl(url: string | null | undefined): string | undefined
export function siteFileUrl(url: string | null | undefined): string | undefined {
  const filesOrigin = process.env.NEXT_PUBLIC_FILES_ORIGIN
  if (!url || !filesOrigin || !url.startsWith(`${filesOrigin}/`)) return url ?? undefined

  try {
    const key = decodeURIComponent(new URL(url).pathname.slice(1))
    return `/api/media/storage?key=${encodeURIComponent(key)}`
  } catch {
    return url
  }
}
