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

/**
 * Server o‘ziga internal fetch qilganda (masalan /api/cron/process-queues) ishlatiladi.
 * Development da ilovani odatda HTTP da ishlatganimiz uchun, https URL ga fetch qilganda
 * ERR_SSL_PACKET_LENGTH_TOO_LONG chiqadi. Shuning uchun dev da har doim http dan foydalanamiz.
 */
export function getAppUrlBaseForInternalFetch(requestOrigin?: string): string {
  const base = getAppUrlBase(requestOrigin || '')
  if (process.env.NODE_ENV === 'development' && base.startsWith('https://')) {
    return base.replace(/^https:\/\//, 'http://')
  }
  return base
}
