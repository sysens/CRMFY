import type { Prisma } from '@prisma/client'

import { normalizeAccentColor } from '@/lib/theme/accent-colors'

export interface DashboardLayoutConfigItem {
  id: string
  label: string
  visible: boolean
}

export interface DashboardBackgroundImage {
  id: string
  name: string
  size: number
  type: string
  url: string
  uploadedAt: string
}

export interface UserDashboardConfig {
  accentColor?: string | null
  backgroundImageUrl?: string | null
  backgroundGalleryImages?: DashboardBackgroundImage[]
  layout?: DashboardLayoutConfigItem[]
}

export function readUserDashboardConfig(value: Prisma.JsonValue | null | undefined): UserDashboardConfig {
  if (!isJsonObject(value)) {
    return {}
  }

  const accentColor = typeof value.accentColor === 'string' ? normalizeAccentColor(value.accentColor) : null
  const backgroundImageUrl = typeof value.backgroundImageUrl === 'string' ? value.backgroundImageUrl : null
  const rawBackgroundGalleryImages = value.backgroundGalleryImages
  const backgroundGalleryImages = Array.isArray(rawBackgroundGalleryImages)
    ? rawBackgroundGalleryImages
        .map((item) => normalizeBackgroundImage(item))
        .filter((item): item is DashboardBackgroundImage => item !== null)
    : undefined
  const rawLayout = value.layout
  const layout = Array.isArray(rawLayout)
    ? rawLayout
        .map((item) => normalizeLayoutItem(item))
        .filter((item): item is DashboardLayoutConfigItem => item !== null)
    : undefined

  return {
    ...(accentColor ? { accentColor } : {}),
    ...(backgroundImageUrl ? { backgroundImageUrl } : {}),
    ...(backgroundGalleryImages ? { backgroundGalleryImages } : {}),
    ...(layout ? { layout } : {}),
  }
}

export function toUserDashboardConfigJson(config: UserDashboardConfig): Prisma.InputJsonObject {
  return {
    ...(config.accentColor !== undefined ? { accentColor: config.accentColor } : {}),
    ...(config.backgroundImageUrl !== undefined ? { backgroundImageUrl: config.backgroundImageUrl } : {}),
    ...(config.backgroundGalleryImages !== undefined
      ? {
          backgroundGalleryImages: config.backgroundGalleryImages.map((image) => ({
            id: image.id,
            name: image.name,
            size: image.size,
            type: image.type,
            url: image.url,
            uploadedAt: image.uploadedAt,
          })),
        }
      : {}),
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

function normalizeBackgroundImage(value: Prisma.JsonValue): DashboardBackgroundImage | null {
  if (!isJsonObject(value)) {
    return null
  }

  const id = typeof value.id === 'string' ? value.id : ''
  const name = typeof value.name === 'string' ? value.name : ''
  const size = typeof value.size === 'number' && Number.isFinite(value.size) ? value.size : 0
  const type = typeof value.type === 'string' ? value.type : ''
  const url = typeof value.url === 'string' ? value.url : ''
  const uploadedAt = typeof value.uploadedAt === 'string' ? value.uploadedAt : ''

  if (!id || !name || !type || !url || !uploadedAt) {
    return null
  }

  return {
    id,
    name,
    size,
    type,
    url,
    uploadedAt,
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
