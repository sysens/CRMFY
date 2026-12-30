import { describe, expect, it } from 'vitest'

import type { Conversation } from '@/lib/types/inbox'
import { getConversationCallTarget } from '../ChatHeader'

const chat = (provider: string, externalChatId: string, phone: string | null = null) =>
  ({
    externalChatId,
    channel: { id: 'ch', name: 'Kanal', provider },
    contact: { id: 'c', name: 'Ali', phone, email: null },
  }) as Conversation

describe('getConversationCallTarget', () => {
  it.each([
    ['telegram', '7712345678'],
    ['instagram', '17841400000000000'],
    ['facebook', '6543210987654321'],
    ['whatsapp', '182736451827364@lid'],
    ['whatsapp', '120363041234567890@g.us'],
  ])('does not treat a %s chat id (%s) as a phone number', (provider, externalChatId) => {
    expect(getConversationCallTarget(chat(provider, externalChatId))).toBeNull()
  })

  it.each([
    ['whatsapp', '998901234567', '998901234567'],
    ['whatsapp', '998901234567@s.whatsapp.net', '998901234567'],
    ['httpsms', '+998901234567', '+998901234567'],
    ['utel', '998901234567', '998901234567'],
  ])('uses the %s chat id %s, which is the phone number', (provider, externalChatId, expected) => {
    expect(getConversationCallTarget(chat(provider, externalChatId))).toBe(expected)
  })

  it('prefers the contact phone', () => {
    expect(getConversationCallTarget(chat('telegram', '7712345678', '+998901112233'))).toBe('+998901112233')
  })
})
