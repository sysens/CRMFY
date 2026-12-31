import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/components/utel/UtelSoftphoneProvider', () => ({ useUtelSoftphone: () => ({ status: 'idle', call: vi.fn() }) }))
const startTelegramCall = vi.hoisted(() => vi.fn())
vi.mock('@/lib/client/telegram-call', async (original) => ({
  ...(await original<typeof import('@/lib/client/telegram-call')>()),
  startTelegramCall,
}))

import { TooltipProvider } from '@/components/ui/tooltip'
import type { Conversation, Message } from '@/lib/types/inbox'
import { ChatDetailsPanel } from '../ChatDetailsPanel'

const conversation = {
  id: 'conv-1',
  externalChatId: '777',
  unreadCount: 0,
  channel: { id: 'ch', name: 'Kanal', provider: 'telegram' },
  contact: {
    id: 'c1',
    name: 'Ali',
    phone: '+998901112233',
    email: null,
    identities: [{ provider: 'telegram', username: 'ali_uz', phone: null, firstName: null, lastName: null }],
  },
  deal: null,
} as unknown as Conversation

const message = (id: string, mediaType: string | null) =>
  ({ id, mediaType, mediaUrl: mediaType && `/uploads/${id}`, text: '', direction: 'in', createdAt: '2027-01-01T00:00:00Z' }) as Message

const fetchMock = vi.fn()
const show = (props: Partial<React.ComponentProps<typeof ChatDetailsPanel>> = {}) =>
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <TooltipProvider>
        <ChatDetailsPanel conversation={conversation} messages={[]} onClose={vi.fn()} {...props} />
      </TooltipProvider>
    </SWRConfig>
  )
const pictures = () => screen.queryAllByRole('button', { name: /Rasmni ochish|Videoni ochish/ })
const page = (messages: Message[], nextCursor: string | null = null) => ({ ok: true, json: async () => ({ messages, nextCursor }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockResolvedValue(page([]))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("mijoz ma'lumotlari va bitimini ko'rsatadi, bosilganda nusxa oladi", async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  show({ conversation: { ...conversation, deal: { id: 'd1', title: 'Kuzgi qabul' } } })

  fireEvent.click(screen.getByRole('button', { name: /ali_uz/ }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('ali_uz'))
  expect(screen.getByText('+998901112233')).toBeVisible()
  expect(screen.getByText('777')).toBeVisible()
  expect(screen.getByRole('link', { name: /Ali/ })).toHaveAttribute('href', '/contacts/c1')
  expect(screen.getByRole('link', { name: /Kuzgi qabul/ })).toHaveAttribute('href', '/deals?id=d1')
})

it("ruxsati yo'q xodimga o'zgartirish amallari ko'rinmaydi", () => {
  show()

  for (const name of [/Yana/, /yaratish/, /Bog'lash/]) expect(screen.queryByRole('button', { name })).toBeNull()
  expect(screen.getByText('Biriktirilmagan')).toBeVisible()
})

it("bitim yaratadi, chatni arxivlaydi va qo'ng'iroq qiladi", async () => {
  const onCreateLead = vi.fn()
  const onArchive = vi.fn()
  show({ onCreateLead, onArchive, canCall: true })

  fireEvent.click(screen.getByRole('button', { name: /Bitim yoki lid yaratish/ }))
  expect(onCreateLead).toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /qo'ng'iroq/ }))
  expect(startTelegramCall).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'conv-1' }))
  fireEvent.keyDown(screen.getByRole('button', { name: 'Yana' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Chatni arxivlash' }))
  expect(onArchive).toHaveBeenCalled()
})

it('rasm va videolarni takrorlamasdan, eskilarini bosqichma-bosqich yuklaydi', async () => {
  fetchMock.mockImplementation(async (url: string) =>
    url.includes('cursor=m2') ? page([message('m1', 'video/mp4')]) : page([message('m2', 'image/jpeg'), message('m3', 'image/jpeg')], 'm2')
  )
  show({ messages: [message('m3', 'image/jpeg'), message('s', 'image/webp'), message('v', 'audio/ogg'), message('m4', 'image/png')] })

  await waitFor(() => expect(pictures()).toHaveLength(3))
  fireEvent.click(screen.getByRole('button', { name: "Yana ko'rsatish" }))
  await waitFor(() => expect(pictures()).toHaveLength(4))
  expect(pictures().at(-1)).toHaveAccessibleName('Videoni ochish')
  expect(screen.queryByRole('button', { name: "Yana ko'rsatish" })).toBeNull()
})

it("rasmlar yuklanmasa, qayta urinish mumkin", async () => {
  fetchMock.mockResolvedValueOnce({ ok: false })
  show()

  fetchMock.mockResolvedValue(page([message('m1', 'image/jpeg')]))
  fireEvent.click(await screen.findByRole('button', { name: /Qayta urinish/ }))
  await waitFor(() => expect(pictures()).toHaveLength(1))
})
