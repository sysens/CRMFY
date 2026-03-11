import { prisma } from "./db"

export function slugifyLeadSource(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export async function ensureLeadSource(workspaceId: string, slug: string, name?: string) {
  const normalizedSlug = slugifyLeadSource(slug)
  const existing = await prisma.leadSource.findFirst({ where: { workspaceId, slug: normalizedSlug } })
  if (existing) {
    if (existing.deletedAt || !existing.active || (name && existing.name !== name)) {
      return prisma.leadSource.update({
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

  const created = await prisma.leadSource.create({
    data: {
      workspaceId,
      slug: normalizedSlug,
      name: name ?? slug,
      active: true,
    },
  })
  return created
}

export async function getLeadSourceByIdOrSlug(workspaceId: string, idOrSlug: string) {
  return prisma.leadSource.findFirst({
    where: {
      workspaceId,
      deletedAt: null,
      OR: [{ id: idOrSlug }, { slug: slugifyLeadSource(idOrSlug) }],
    },
  })
}
