import { TelegramClient } from 'telegram'
import type { Redis } from 'ioredis'
import { buildTelegramAvatarCacheKey, TELEGRAM_AVATAR_CACHE_TTL_SECONDS } from './avatar-cache'
import { logger } from './logger'
import { uploadToR2 } from './r2-storage'

export function scheduleProfilePhotoCacheFill(
  params: {
    publisher: Redis | null
    client: TelegramClient
    workspaceId: string
    userId: string
  }
): void {
  if (!params.publisher) return

  const avatarCacheKey = buildTelegramAvatarCacheKey(params.userId)
  setImmediate(() => {
    params.publisher
      ?.get(avatarCacheKey)
      .then((cached) => {
        if (cached) return undefined

        return (async () => {
          try {
            const buffer = await params.client.downloadProfilePhoto(params.userId) as Buffer
            if (!buffer || buffer.length === 0) return

            const fileName = `profile_${params.userId}_${Date.now()}.jpg`
            const r2Key = `${params.workspaceId}/telegram/avatars/${fileName}`
            const url = await uploadToR2(r2Key, buffer, 'image/jpeg')
            await params.publisher?.setex(
              avatarCacheKey,
              TELEGRAM_AVATAR_CACHE_TTL_SECONDS,
              url
            )
            logger.info(`Profile photo uploaded (background) for user ${params.userId}: ${url}`)
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err)
            logger.debug(`Could not download profile photo for ${params.userId}: ${message}`)
          }
        })()
      })
      .catch(() => {})
  })
}
