import type { Prisma } from '@prisma/client'

export interface DashboardLayoutConfigItem {
  id: string
  label: string
  visible: boolean
}

export interface UserDashboardConfig {
  backgroundImageUrl?: string | null
  layout?: DashboardLayoutConfigItem[]
}

export function readUserDashboardConfig(value: Prisma.JsonValue | null | undefined): UserDashboardConfig {
  if (!isJsonObject(value)) {
    return {}
  }

  const backgroundImageUrl = typeof value.backgroundImageUrl === 'string' ? value.backgroundImageUrl : null
  const rawLayout = value.layout
  const layout = Array.isArray(rawLayout)
    ? rawLayout
        .map((item) => normalizeLayoutItem(item))
        .filter((item): item is DashboardLayoutConfigItem => item !== null)
    : undefined

  return {
    ...(backgroundImageUrl ? { backgroundImageUrl } : {}),
    ...(layout ? { layout } : {}),
  }
}

export function toUserDashboardConfigJson(config: UserDashboardConfig): Prisma.InputJsonObject {
  return {
    ...(config.backgroundImageUrl !== undefined ? { backgroundImageUrl: config.backgroundImageUrl } : {}),
    ...(config.layout
      ? {
          layout: config.layout.map((item) => ({
            id: item.id,
            label: item.label,
            visible: item.visible,
          })),
        }
      : {}),
  }
}

function normalizeLayoutItem(value: Prisma.JsonValue): DashboardLayoutConfigItem | null {
  if (!isJsonObject(value)) {
    return null
  }

  const id = typeof value.id === 'string' ? value.id : typeof value.i === 'string' ? value.i : ''
  if (!id) {
    return null
  }

  const label = typeof value.label === 'string' ? value.label : id

  return {
    id,
    label,
    visible: value.visible !== false,
  }
}

function isJsonObject(value: Prisma.JsonValue | null | undefined): value is Prisma.JsonObject {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}
