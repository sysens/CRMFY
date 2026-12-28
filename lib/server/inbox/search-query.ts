export const MESSAGE_SEARCH_MAX_QUERY_LENGTH = 200
const MESSAGE_SEARCH_MAX_TOKENS = 8

/**
 * Foydalanuvchi kiritgan matndan xavfsiz Postgres tsquery quradi.
 * To'g'ridan-to'g'ri `q.split(' ').join(' & ')` operator belgilari (`&`, `|`, `!`,
 * `(`, `:`, `'` ...) bilan sintaksis xatosiga (HTTP 500) olib kelardi — endi har bir
 * token faqat harf/raqam/pastki chiziqdan iborat bo'ladi.
 */
export function buildMessageSearchTsQuery(raw: string): string | null {
  const tokens = raw
    .slice(0, MESSAGE_SEARCH_MAX_QUERY_LENGTH)
    .split(/\s+/)
    .map((token) => token.replace(/[^\p{L}\p{N}_]+/gu, ""))
    .filter((token) => token.length > 0)
    .slice(0, MESSAGE_SEARCH_MAX_TOKENS)

  if (tokens.length === 0) return null
  return tokens.join(" & ")
}
