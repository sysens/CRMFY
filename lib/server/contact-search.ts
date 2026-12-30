import type { Prisma } from "@prisma/client"

import { APOSTROPHE_PATTERN } from "@/lib/shared/apostrophes"
import { phoneSearchDigits } from "@/lib/shared/phone"

export { phoneSearchDigits }

const MAX_QUERY_LENGTH = 200
const APOSTROPHES = ["'", "\u02BB", "\u02BC", "\u2018", "\u2019", "`"]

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
  const text = { contains: query, mode: "insensitive" as const }
  const phone = { contains: phoneSearchDigits(query) ?? query }
  // shortcut: bitta so'rovdagi hamma apostrof bir xil deb olinadi, aralash yozilgan ismlar chiqsa — normallashtirilgan ustun
  const names = new Set([query, ...APOSTROPHES.map((char) => query.replace(APOSTROPHE_PATTERN, char))])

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
              { username: { contains: query.replace(/^@(?=.)/, ""), mode: "insensitive" as const } },
              { phone },
            ],
          },
        },
      },
    ],
  }
}
