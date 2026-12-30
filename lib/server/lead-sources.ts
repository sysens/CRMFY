import { Prisma } from "@prisma/client"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

import { prisma } from "./db"

type DbClient = Prisma.TransactionClient | typeof prisma

/** Kirill harflari ham saqlanadi, aks holda "Реклама 1" va "Сайт 1" bitta "1" slugiga tushib qoladi */
export function slugifyLeadSource(input: string): string {
  return input
    .trim()
    .toLowerCase()
    // \p{Lm} — oʻ/gʻ dagi tutuq belgisi: oddiy apostrof kabi ajratuvchi
    .replace(/(?:[^\p{L}\p{N}]|\p{Lm})+/gu, "-")
    .replace(/^-+|-+$/g, "")
}

/** Slug bo'yicha manba: avval tirik qator, bo'lmasa eng so'nggi o'chirilgani */
export function findLeadSourceIncludingDeleted(workspaceId: string, slug: string, db: DbClient = prisma) {
  return db.leadSource.findFirst({
    where: { workspaceId, slug },
    orderBy: { deletedAt: { sort: "desc", nulls: "first" } },
  })
}

/**
 * Kanallar uchun manbani topadi yoki yaratadi. Admin sozlamada o'zgartirgan nom va
 * faollik saqlanadi; o'chirilgan manba faqat tiklanadi (nofaol holicha).
 */
export async function ensureLeadSource(
  workspaceId: string,
  slug: string,
  name?: string,
  db: DbClient = prisma,
) {
  const normalizedSlug = slugifyLeadSource(slug)
  const existing = await findLeadSourceIncludingDeleted(workspaceId, normalizedSlug, db)
  if (existing) {
    if (!existing.deletedAt) return existing
    return db.leadSource.update({
      where: { id: existing.id, workspaceId },
      data: { deletedAt: null },
    })
  }

  try {
    return await db.leadSource.create({
      data: {
        workspaceId,
        slug: normalizedSlug,
        name: name ?? slug,
        active: true,
      },
    })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      const conflict = await db.leadSource.findFirst({
        where: {
          workspaceId,
          slug: normalizedSlug,
          deletedAt: null,
        },
      })
      if (conflict) {
        return conflict
      }
    }
    throw error
  }
}

export async function getLeadSourceByIdOrSlug(workspaceId: string, idOrSlug: string, db: DbClient = prisma) {
  return db.leadSource.findFirst({
    where: {
      workspaceId,
      deletedAt: null,
      OR: [{ id: idOrSlug }, { slug: slugifyLeadSource(idOrSlug) }],
    },
  })
}
