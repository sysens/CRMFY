import { Prisma } from "@prisma/client"

import { DEFAULT_SERVICE_TYPES, EDUCATION_SERVICE_TYPE_KEYS } from "@/lib/service-types"

import { prisma } from "./db"
import { isWorkspaceModuleEnabled } from "./workspace-settings"

type DbClient = Prisma.TransactionClient | typeof prisma
const seededDefaultServiceTypeWorkspaces = new Set<string>()

function slugifyServiceTypeKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    // Kirillcha nomlar ham kalit bo'la olsin; \p{Lm} — oʻ/gʻ dagi tutuq belgisi
    .replace(/[^\p{L}\p{N}_\s-]|\p{Lm}/gu, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
}

export async function ensureDefaultServiceTypes(workspaceId: string, db: DbClient = prisma) {
  if (!workspaceId) return []

  const seedCacheKey = `${workspaceId}:${DEFAULT_SERVICE_TYPES.map((serviceType) => serviceType.key).join(",")}`
  if (!seededDefaultServiceTypeWorkspaces.has(seedCacheKey)) {
    await db.serviceType.createMany({
      data: DEFAULT_SERVICE_TYPES.map((serviceType) => ({
        workspaceId,
        key: serviceType.key,
        name: serviceType.name,
        isSystem: serviceType.isSystem,
      })),
      skipDuplicates: true,
    })
    seededDefaultServiceTypeWorkspaces.add(seedCacheKey)
  }

  return db.serviceType.findMany({
    where: { workspaceId },
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
  })
}

/** Ta'lim moduli o'chiq bo'lsa uning yo'nalishlari tanlovga chiqmaydi; ularga bog'langan eski yozuvlar o'zgarmaydi */
export async function isServiceTypeHidden(workspaceId: string, key: string): Promise<boolean> {
  return EDUCATION_SERVICE_TYPE_KEYS.includes(key) && !(await isWorkspaceModuleEnabled(workspaceId, "education"))
}

export async function listServiceTypes(workspaceId: string, db: DbClient = prisma) {
  const serviceTypes = await ensureDefaultServiceTypes(workspaceId, db)
  if (await isWorkspaceModuleEnabled(workspaceId, "education")) return serviceTypes
  return serviceTypes.filter((serviceType) => !EDUCATION_SERVICE_TYPE_KEYS.includes(serviceType.key))
}

export async function getServiceTypeById(workspaceId: string, serviceTypeId: string, db: DbClient = prisma) {
  await ensureDefaultServiceTypes(workspaceId, db)
  return db.serviceType.findFirst({
    where: {
      id: serviceTypeId,
      workspaceId,
    },
  })
}

export async function getServiceTypeByKey(workspaceId: string, key: string, db: DbClient = prisma) {
  await ensureDefaultServiceTypes(workspaceId, db)
  return db.serviceType.findFirst({
    where: {
      workspaceId,
      key,
    },
  })
}

export async function createServiceType(workspaceId: string, name: string, db: DbClient = prisma) {
  const trimmedName = name.trim()
  if (!trimmedName) {
    throw new Error("invalid_service_type_name")
  }

  await ensureDefaultServiceTypes(workspaceId, db)

  const existingByName = await db.serviceType.findFirst({
    where: {
      workspaceId,
      name: {
        equals: trimmedName,
        mode: "insensitive",
      },
    },
  })
  if (existingByName) {
    return { serviceType: existingByName, created: false as const }
  }

  const baseKey = slugifyServiceTypeKey(trimmedName)
  if (!baseKey) {
    throw new Error("invalid_service_type_name")
  }

  let key = baseKey
  let suffix = 2

  for (;;) {
    const existing = await db.serviceType.findFirst({
      where: {
        workspaceId,
        key,
      },
      select: { id: true },
    })
    if (!existing) break
    key = `${baseKey}-${suffix}`
    suffix += 1
  }

  const createdServiceType = await db.serviceType.create({
    data: {
      workspaceId,
      key,
      name: trimmedName,
      isSystem: false,
    },
  })

  return { serviceType: createdServiceType, created: true as const }
}
