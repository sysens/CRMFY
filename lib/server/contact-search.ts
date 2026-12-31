import type { Prisma } from "@prisma/client"

import { APOSTROPHE_PATTERN } from "@/lib/shared/apostrophes"
import { phoneSearchDigits } from "@/lib/shared/phone"

export { phoneSearchDigits }

const MAX_QUERY_LENGTH = 200
const APOSTROPHES = ["'", "\u02BB", "\u02BC", "\u2018", "\u2019", "`"]

/** Prisma `contains` ham, xom LIKE ham `%` va `_` ni andoza deb o'qiydi: foydalanuvchi yozgan belgi o'zicha qidirilsin */
export function escapeLikePattern(text: string): string {
  return text.replace(/[%_\\]/g, "\\$&")
}

/** LIKE uchun: qaysi apostrof yozilganidan qat'i nazar mos kelsin ("G'ulom" = "Gʻulom") */
export function apostrophesToLikeWildcard(pattern: string): string {
  return pattern.replace(APOSTROPHE_PATTERN, "_")
}

/**
 * Kontakt qidiruvi: ism, email, telefon va messenger akkauntlari.
 * Ro'yxat, eksport va tanlagichlar bitta shartdan foydalanadi — natijalari farq qilmasin.
 */
export function buildContactSearchWhere(raw: string): Prisma.ContactWhereInput {
  const query = raw.trim().slice(0, MAX_QUERY_LENGTH)
  const pattern = escapeLikePattern(query)
  const text = { contains: pattern, mode: "insensitive" as const }
  const phone = { contains: phoneSearchDigits(query) ?? pattern }
  // shortcut: bitta so'rovdagi hamma apostrof bir xil deb olinadi, aralash yozilgan ismlar chiqsa — normallashtirilgan ustun
  const names = new Set([pattern, ...APOSTROPHES.map((char) => pattern.replace(APOSTROPHE_PATTERN, char))])

  return {
    OR: [
      ...[...names].map((name) => ({ name: { contains: name, mode: "insensitive" as const } })),
      { email: text },
      { phone },
      {
        identities: {
          some: {
            OR: [
              { externalId: text },
              { username: { contains: pattern.replace(/^@(?=.)/, ""), mode: "insensitive" as const } },
              { phone },
            ],
          },
        },
      },
    ],
  }
}
