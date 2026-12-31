import { invalidateConversationsCache } from '../cache/workspace-cache'
import { prisma } from '../db'
import { logger } from '../logger'
import { broadcastRealtime } from '../realtime'
import { downloadProfilePhoto } from './client/profile-photo'

const inProgress = new Set<string>()

export function sanitizeAvatarUrl(value?: string | null): string | undefined {
  if (!value || typeof value !== 'string') return undefined
  const normalized = value.trim()
  if (!normalized) return undefined
  if (normalized.startsWith('[Avatar xato]')) return undefined
  if (normalized.startsWith('tg://')) return normalized

  try {
    const parsed = new URL(normalized)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return normalized
    }
  } catch {
    return undefined
  }

  return undefined
}

/**
 * Rasmi yo'q mijozning profil rasmini Telegram'dan oladi. Telegram bir necha soniya javob berishi
 * mumkin, shuning uchun chaqiruvchi kutmaydi: rasm kelganda inbox o'zi yangilanadi.
 */
export async function fillTelegramContactAvatar(
  workspaceId: string,
  channelAccountId: string,
  chatId: string,
  contactId: string
): Promise<void> {
  // Bir mijozdan ketma-ket kelgan xabarlar rasmni bir marta so'raydi
  if (inProgress.has(contactId)) return
  inProgress.add(contactId)

  try {
    const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { avatarUrl: true } })
    if (!contact || contact.avatarUrl) return

    const photo = await downloadProfilePhoto(channelAccountId, workspaceId, chatId)
    const avatarUrl = sanitizeAvatarUrl(photo.url)
    if (!avatarUrl) return

    const { count } = await prisma.contact.updateMany({
      where: { id: contactId, workspaceId, avatarUrl: null },
      data: { avatarUrl },
    })
    if (count === 0) return

    await invalidateConversationsCache(workspaceId)
    const conversation = await prisma.conversation.findUnique({
      where: {
        workspaceId_channelAccountId_externalChatId: { workspaceId, channelAccountId, externalChatId: chatId },
      },
      select: { id: true },
    })
    if (!conversation) return
    await broadcastRealtime(workspaceId, {
      type: 'conversation_updated',
      payload: { conversationId: conversation.id, contactId },
    })
  } catch (error) {
    logger.warn({ err: error, channelAccountId, contactId }, 'Failed to fill Telegram contact avatar')
  } finally {
    inProgress.delete(contactId)
  }
}
