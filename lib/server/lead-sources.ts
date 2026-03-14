import { Prisma } from "@prisma/client"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"

import { prisma } from "./db"

type DbClient = Prisma.TransactionClient | typeof prisma

export function slugifyLeadSource(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export async function ensureLeadSource(
  workspaceId: string,
  slug: string,
  name?: string,
  db: DbClient = prisma,
) {
  const normalizedSlug = slugifyLeadSource(slug)
  const existing = await db.leadSource.findFirst({ where: { workspaceId, slug: normalizedSlug } })
  if (existing) {
    if (existing.deletedAt || !existing.active || (name && existing.name !== name)) {
      return db.leadSource.update({
        where: { id: existing.id, workspaceId },
        data: {
          deletedAt: null,
          active: true,
          name: name ?? existing.name,
        },
      })
    }
    return existing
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
