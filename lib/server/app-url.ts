/**
 * APP_URL ni trailing slash siz qaytaradi.
 * URL yig‘ishda double slash va redirect muammolarini oldini oladi.
 *
 * @param fallback — faqat process.env.APP_URL o‘rnatilmaganda ishlatiladi (qaytariladigan qiymat emas).
 *                   Productionda "" berilsa ham, APP_URL bor bo‘lsa shu qaytariladi.
 */
export function getAppUrlBase(fallback = ''): string {
  const raw = process.env.APP_URL || fallback
  return typeof raw === 'string' ? raw.replace(/\/$/, '') : ''
}
