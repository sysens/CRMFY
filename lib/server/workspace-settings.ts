import { prisma } from "./db"
import { getCached, setCache, invalidateCache } from "./cache"
import { logger } from "./logger"
import {
  DEFAULT_INDUSTRY,
  DEFAULT_WORKSPACE_LOCALIZATION,
  isModuleEnabled,
  normalizeEnabledModules,
  type WorkspaceModuleKey,
  type WorkspaceSettingsDto,
} from "@/lib/shared/workspace-modules"

const REDIS_TTL_SECONDS = 5 * 60
// withAuth har so'rovda modulni tekshiradi — Redis round-trip'ni kamaytirish uchun
// qisqa muddatli in-process kesh. Boshqa instance'larda o'zgarish ko'pi bilan shu muddatda ko'rinadi.
const MEMORY_TTL_MS = 15_000
const MEMORY_MAX_ENTRIES = 1_000

const memoryCache = new Map<string, { value: WorkspaceSettingsDto; expiresAt: number }>()

const cacheKey = (workspaceId: string) => `workspace:settings:v1:${workspaceId}`

const workspaceSettingsSelect = {
  industry: true,
  enabledModules: true,
  defaultCurrency: true,
  timezone: true,
  locale: true,
  country: true,
} as const

function toDto(row: {
  industry: string | null
  enabledModules: string[] | null
  defaultCurrency: string | null
  timezone: string | null
  locale: string | null
  country: string | null
}): WorkspaceSettingsDto {
  return {
    industry: row.industry || DEFAULT_INDUSTRY,
    enabledModules: normalizeEnabledModules(row.enabledModules),
    defaultCurrency: row.defaultCurrency || DEFAULT_WORKSPACE_LOCALIZATION.defaultCurrency,
    timezone: row.timezone || DEFAULT_WORKSPACE_LOCALIZATION.timezone,
    locale: row.locale || DEFAULT_WORKSPACE_LOCALIZATION.locale,
    country: row.country ?? null,
  }
}

function rememberInMemory(workspaceId: string, value: WorkspaceSettingsDto) {
  if (memoryCache.size >= MEMORY_MAX_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value
    if (oldestKey) memoryCache.delete(oldestKey)
  }
  memoryCache.set(workspaceId, { value, expiresAt: Date.now() + MEMORY_TTL_MS })
}

export async function getWorkspaceSettings(workspaceId: string): Promise<WorkspaceSettingsDto> {
  const memo = memoryCache.get(workspaceId)
  if (memo && memo.expiresAt > Date.now()) return memo.value

  const cached = await getCached<WorkspaceSettingsDto>(cacheKey(workspaceId))
  if (cached) {
    const normalized = toDto(cached)
    rememberInMemory(workspaceId, normalized)
    return normalized
  }

  const row = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: workspaceSettingsSelect,
  })
  if (!row) {
    throw new Error(`Workspace not found: ${workspaceId}`)
  }

  const dto = toDto(row)
  rememberInMemory(workspaceId, dto)
  await setCache(cacheKey(workspaceId), dto, REDIS_TTL_SECONDS)
  return dto
}

export async function isWorkspaceModuleEnabled(
  workspaceId: string,
  module: WorkspaceModuleKey
): Promise<boolean> {
  try {
    const settings = await getWorkspaceSettings(workspaceId)
    return isModuleEnabled(settings.enabledModules, module)
  } catch (error) {
    // Sozlamalarni o'qib bo'lmasa (DB uzilishi) — mavjud funksionallikni bloklamaymiz.
    logger.warn({ err: error, workspaceId, module }, "[WorkspaceSettings] module check failed, allowing")
    return true
  }
}

export type WorkspaceSettingsPatch = Partial<
  Pick<WorkspaceSettingsDto, "industry" | "defaultCurrency" | "timezone" | "locale" | "country">
> & { enabledModules?: WorkspaceModuleKey[] }

export async function updateWorkspaceSettings(
  workspaceId: string,
  patch: WorkspaceSettingsPatch
): Promise<WorkspaceSettingsDto> {
  const row = await prisma.workspace.update({
    where: { id: workspaceId },
    data: {
      ...(patch.industry !== undefined ? { industry: patch.industry } : {}),
      ...(patch.enabledModules !== undefined
        ? { enabledModules: normalizeEnabledModules(patch.enabledModules) }
        : {}),
      ...(patch.defaultCurrency !== undefined ? { defaultCurrency: patch.defaultCurrency } : {}),
      ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
      ...(patch.locale !== undefined ? { locale: patch.locale } : {}),
      ...(patch.country !== undefined ? { country: patch.country } : {}),
    },
    select: workspaceSettingsSelect,
  })

  await invalidateWorkspaceSettings(workspaceId)
  const dto = toDto(row)
  rememberInMemory(workspaceId, dto)
  return dto
}

export async function invalidateWorkspaceSettings(workspaceId: string): Promise<void> {
  memoryCache.delete(workspaceId)
  await invalidateCache(cacheKey(workspaceId))
}

/** Faqat testlar uchun */
export function __resetWorkspaceSettingsMemoryCache() {
  memoryCache.clear()
}
