import type { Prisma } from "@prisma/client"

import { escapeLikePattern } from "@/lib/server/contact-search"

export const CONVERSATION_SEARCH_MAX_QUERY_LENGTH = 100
export const MESSAGE_SEARCH_MAX_QUERY_LENGTH = 200
const MESSAGE_SEARCH_MAX_TOKENS = 8

/**
 * Inbox ro'yxati qidiruvi: kontakt ismi, telefoni, username, chat ID va bitim nomi.
 * Natija `OR` qaytaradi, scope where'i ham `OR` — shuning uchun chaqiruvchi uni
 * albatta `AND` ichiga qo'yadi, aks holda biri ikkinchisini bekor qiladi.
 */
export function buildConversationSearchWhere(raw: string): Prisma.ConversationWhereInput {
  const query = raw.trim().slice(0, CONVERSATION_SEARCH_MAX_QUERY_LENGTH)
  const pattern = escapeLikePattern(query)
  const text = { contains: pattern, mode: "insensitive" as const }
  const username = { contains: pattern.replace(/^@(?=.)/, ""), mode: "insensitive" as const }
  // "+998 90 123-45-67" ham bazadagi "+998901234567" ga mos kelishi kerak
  const phone = { contains: /^\+?[\d\s()-]*\d[\d\s()-]*$/.test(query) ? query.replace(/\D/g, "") : pattern }

  return {
    OR: [
      { externalChatId: phone },
      { deal: { title: text } },
      {
        contact: {
          OR: [
            { name: text },
            { phone },
            {
              identities: {
                some: { OR: [{ username }, { phone }, { firstName: text }, { lastName: text }] },
              },
            },
          ],
        },
      },
    ],
  }
}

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
