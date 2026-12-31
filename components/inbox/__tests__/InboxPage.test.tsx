import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import type { ChatArea as ChatAreaType } from '@/components/inbox/ChatArea'
import type { ConversationsSidebar as SidebarType } from '@/components/inbox/ConversationsSidebar'

const mocks = vi.hoisted(() => ({
  fetchWithCsrf: vi.fn(),
  confirmAsync: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
  router: { replace: vi.fn() },
  search: { value: new URLSearchParams() },
  sound: { playNotificationSound: vi.fn(), showBrowserNotification: vi.fn() },
}))

vi.mock('next/navigation', () => ({
  useRouter: () => mocks.router,
  useSearchParams: () => mocks.search.value,
}))
vi.mock('@/lib/client/sound-manager', () => mocks.sound)
vi.mock('sonner', () => ({ toast: mocks.toast }))
vi.mock('@/lib/client/fetch-with-csrf', () => ({ fetchWithCsrf: mocks.fetchWithCsrf }))
vi.mock('@/lib/client/use-pusher', () => ({
  usePusher: vi.fn(),
  useRealtimeConnection: () => ({ isConnected: false }),
}))
vi.mock('@/components/ui/confirm-dialog', () => ({
  useConfirmDialog: () => ({ confirmAsync: mocks.confirmAsync }),
}))
vi.mock('@/components/inbox/ScriptPlayer', () => ({ ScriptPlayer: () => null }))
vi.mock('@/components/inbox', () => ({
  LinkModal: () => null,
  CreateLeadModal: () => null,
  SmsBroadcastModal: () => null,
  ConversationsSidebar: (props: ComponentProps<typeof SidebarType>) => (
    <div>
      <input aria-label="qidiruv" value={props.searchQuery} onChange={(event) => props.onSearchChange(event.target.value)} />
      <button onClick={props.onShowBlocked}>bloklanganlar</button>
      {props.failed && <button onClick={props.onRefresh}>{"ro'yxatni qayta yuklash"}</button>}
      <button aria-pressed={props.unreadOnly} onClick={props.onShowUnread}>{"o'qilmaganlar"}</button>
      <button onClick={() => props.onSourceFilterChange('telegram')}>{`manba ${props.sourceFilter}`}</button>
      {props.conversations.map((item) => (
        <div key={item.id}>
          <button onClick={() => props.onSelectConversation(item.id)}>{`ochish ${item.id}`}</button>
          <span>{`o'qilmagan ${item.id}: ${item.unreadCount}`}</span>
          {props.canDelete && <button onClick={() => props.onAction(item.id, 'delete')}>{`o'chirish ${item.id}`}</button>}
          <button onClick={() => props.onAction(item.id, item.blockedAt ? 'unblock' : 'block')}>
            {`${item.blockedAt ? 'blokdan chiqarish' : 'bloklash'} ${item.id}`}
          </button>
        </div>
      ))}
    </div>
  ),
  ChatArea: (props: ComponentProps<typeof ChatAreaType>) => (
    <div>
      <textarea aria-label="javob" value={props.replyText} onChange={(event) => props.onReplyChange(event.target.value)} />
      {props.canSend && <button onClick={props.onSend}>yuborish</button>}
      <button onClick={props.onBack}>{"ro'yxatga"}</button>
      {props.onMarkAsRead && <button onClick={props.onMarkAsRead}>{"o'qildi"}</button>}
      {props.conversation &&<h2>{props.conversation.contact?.name}</h2>}
      {props.onLinkClick && <button onClick={props.onLinkClick}>{"bog'lash"}</button>}
      <input aria-label="fayl" type="file" onChange={(event) => props.onAddAttachments(event.target.files)} />
      {props.templates.map((template) => (
        <button key={template.id} onClick={() => props.onTemplateSelect(template)}>{template.name}</button>
      ))}
      {props.onEdit && <button onClick={() => void props.onEdit?.('m-a', 'qancha')}>tahrirlash</button>}
      <ul>{props.messages.map((message) => <li key={message.id}>{message.text}</li>)}</ul>
      {props.messagesFailed && <button onClick={props.onRetryMessages}>qayta yuklash</button>}
    </div>
  ),
}))

import { InboxPage } from '@/components/InboxPage'
import { clearInboxMessageCache } from '@/components/inbox/hooks/use-inbox-messages'
import { api } from '@/lib/client/api'
import { usePusher } from '@/lib/client/use-pusher'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const message = (id: string, text: string) => ({
  id, text, direction: 'in', status: 'sent', createdAt: '2026-10-01T10:00:00.000Z',
  mediaUrl: null, mediaType: null, mediaGroupId: null, externalMessageId: null,
})
const conversation = (id: string, lastMessageId: string, unreadCount = 0) => ({
  id, externalChatId: `chat-${id}`, unreadCount, lastMessageAt: '2026-10-01T10:00:00.000Z',
  archivedAt: null, blockedAt: null as string | null,
  contact: { id: `contact-${id}`, name: `Mijoz ${id}`, phone: null, email: null },
  deal: null, channel: { id: 'ch', name: 'TG', provider: 'telegram' },
  lastMessage: { id: lastMessageId, text: 'x', direction: 'in', createdAt: '2026-10-01T10:00:00.000Z' },
})

let conversations: ReturnType<typeof conversation>[]
let messages: Record<string, ReturnType<typeof message>[]>
let requests: URL[]
let failingChat: string | null
let failingList: boolean
let permissions: Record<string, Record<string, boolean>>
let unlisted: ReturnType<typeof conversation> | null

const reply = () => screen.getByLabelText<HTMLTextAreaElement>('javob')
const type = (text: string) => fireEvent.change(reply(), { target: { value: text } })
const open = async (id: string) => fireEvent.click(await screen.findByText(`ochish ${id}`))

const receive = (chatId: string, received: ReturnType<typeof message>, extra: Record<string, unknown> = {}) =>
  act(async () => {
    vi.mocked(usePusher).mock.lastCall?.[0].onMessage?.({
      type: 'message.received',
      payload: { conversationId: chatId, messageId: received.id, message: received, ...extra },
    } as never)
  })

function setTabHidden(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(hidden ? 'hidden' : 'visible')
}

function renderInbox() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <InboxPage />
    </SWRConfig>
  )
}

describe('InboxPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    conversations = [conversation('a', 'm-a'), conversation('b', 'm-b')]
    messages = { a: [message('m-a', 'salom a')], b: [message('m-b', 'salom b')] }
    requests = []
    failingChat = null
    failingList = false
    permissions = {}
    unlisted = null
    mocks.search.value = new URLSearchParams()
    setTabHidden(false)
    mocks.fetchWithCsrf.mockImplementation(async () => json({}))
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost')
      requests.push(url)
      const chatId = /conversations\/(\w+)\/messages$/.exec(url.pathname)?.[1]
      if (chatId === failingChat) return json({ error: 'xato' }, 500)
      if (chatId) return json({ messages: messages[chatId], nextCursor: null })
      if (url.pathname === '/api/inbox/conversations') {
        if (failingList) return json({ error: 'xato' }, 500)
        return json({
          conversations, nextCursor: null, availableProviders: ['telegram'],
          totalCount: conversations.length, unreadConversationCount: 0,
        })
      }
      if (url.pathname.startsWith('/api/inbox/conversations/')) {
        return unlisted ? json({ conversation: unlisted }) : json({ error: 'topilmadi' }, 404)
      }
      if (url.pathname === '/api/me/permissions') return json({ permissions })
      if (url.pathname === '/api/inbox-templates') {
        return json({ templates: [{ id: 't-1', name: 'shablon', body: 'Salom {{contact.name}}' }] })
      }
      return json({})
    }))
  })

  afterEach(() => {
    cleanup()
    clearInboxMessageCache()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('shows an edited message only after the channel accepted it', async () => {
    renderInbox()
    await open('a')
    await screen.findByText('salom a')

    mocks.fetchWithCsrf.mockImplementation(async () => json({ error: '48 soatdan oshgan' }, 400))
    fireEvent.click(screen.getByText('tahrirlash'))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith('48 soatdan oshgan'))
    expect(screen.getByText('salom a')).toBeTruthy()

    mocks.fetchWithCsrf.mockImplementation(async () => json({ success: true }))
    fireEvent.click(screen.getByText('tahrirlash'))
    expect(await screen.findByText('qancha')).toBeTruthy()
    expect(mocks.fetchWithCsrf).toHaveBeenLastCalledWith(
      '/api/inbox/conversations/a/messages/m-a',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ text: 'qancha' }) })
    )
  })

  it('says that the list failed to load and loads it on retry', async () => {
    failingList = true
    renderInbox()
    const retry = await screen.findByText("ro'yxatni qayta yuklash")

    failingList = false
    fireEvent.click(retry)

    expect(await screen.findByText('ochish a')).toBeTruthy()
    expect(screen.queryByText("ro'yxatni qayta yuklash")).toBeNull()
  })

  it('keeps a separate draft for every chat', async () => {
    renderInbox()
    await open('a')
    type('faqat a uchun')

    await open('b')
    expect(reply().value).toBe('')
    type('faqat b uchun')

    await open('a')
    expect(reply().value).toBe('faqat a uchun')
  })

  it('goes back to the list on a narrow screen and keeps the draft', async () => {
    renderInbox()
    await open('a')
    await screen.findByText('salom a')
    type('qoralama')

    fireEvent.click(screen.getByText("ro'yxatga"))
    await waitFor(() => expect(screen.queryByText('salom a')).toBeNull())
    expect(screen.queryByText('Mijoz a', { selector: 'h2' })).toBeNull()

    await open('a')
    expect(await screen.findByText('salom a')).toBeTruthy()
    expect(reply().value).toBe('qoralama')
  })

  it('returns a failed message to the chat it was written in, not to the open one', async () => {
    let failSend: (response: Response) => void = () => undefined
    mocks.fetchWithCsrf.mockImplementation((url: string) =>
      url.endsWith('/a/messages')
        ? new Promise<Response>((resolve) => { failSend = resolve })
        : Promise.resolve(json({}))
    )
    renderInbox()
    await open('a')
    type('uzun matn')
    fireEvent.click(screen.getByText('yuborish'))
    expect(reply().value).toBe('')

    await open('b')
    type('b qoralamasi')
    await act(async () => failSend(json({ error: 'Xabar juda uzun' }, 400)))

    expect(mocks.toast.error).toHaveBeenCalledWith('Mijoz a: Xabar juda uzun')
    expect(reply().value).toBe('b qoralamasi')
    await screen.findByText('salom b')
    expect(screen.queryByText('uzun matn', { selector: 'li' })).toBeNull()

    await open('a')
    expect(reply().value).toBe('uzun matn')
  })

  it('does not upload a file again when a failed message is sent once more', async () => {
    const upload = vi.spyOn(api.upload, 'file').mockResolvedValue({ url: 'https://cdn.test/rasm.png' })
    mocks.fetchWithCsrf.mockImplementation(async (url: string) =>
      url.endsWith('/a/messages') ? json({ error: 'xato' }, 500) : json({})
    )
    const sends = () => mocks.fetchWithCsrf.mock.calls.filter(([url]) => url.endsWith('/a/messages'))
    renderInbox()
    await open('a')
    fireEvent.change(screen.getByLabelText('fayl'), {
      target: { files: [new File(['x'], 'rasm.png', { type: 'image/png' })] },
    })

    fireEvent.click(screen.getByText('yuborish'))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByText('yuborish'))
    await waitFor(() => expect(sends()).toHaveLength(2))

    expect(upload).toHaveBeenCalledTimes(1)
    expect(sends()[1][1].body).toContain('https://cdn.test/rasm.png')
    upload.mockRestore()
  })

  it("never shows another client's messages when a chat fails to load, and loads it on retry", async () => {
    conversations = [conversation('a', 'm-a'), conversation('b', 'm-b', 1)]
    failingChat = 'b'
    renderInbox()
    await open('a')
    await screen.findByText('salom a')

    await open('b')
    const retry = await screen.findByText('qayta yuklash')
    expect(screen.queryByText('salom a')).toBeNull()
    expect(mocks.fetchWithCsrf).not.toHaveBeenCalledWith('/api/inbox/conversations/b/read', expect.anything())

    failingChat = null
    fireEvent.click(retry)
    expect(await screen.findByText('salom b')).toBeTruthy()
    expect(screen.queryByText('qayta yuklash')).toBeNull()
  })

  it('loads the whole chat when a new message arrives after a failed load', async () => {
    failingChat = 'b'
    renderInbox()
    await open('b')
    await screen.findByText('qayta yuklash')

    failingChat = null
    messages.b = [message('m-b', 'salom b'), message('m-new', 'yangi xabar')]
    await act(async () => {
      vi.mocked(usePusher).mock.lastCall?.[0].onMessage?.({
        type: 'message.received',
        payload: { conversationId: 'b', messageId: 'm-new', message: message('m-new', 'yangi xabar') },
      } as never)
    })

    expect(await screen.findByText('salom b')).toBeTruthy()
    expect(screen.getAllByText('yangi xabar')).toHaveLength(1)
    expect(screen.queryByText('qayta yuklash')).toBeNull()
  })

  it('asks before blocking and unblocks from the blocked view', async () => {
    renderInbox()
    mocks.confirmAsync.mockResolvedValueOnce(false)
    fireEvent.click(await screen.findByText('bloklash a'))
    await waitFor(() => expect(mocks.confirmAsync).toHaveBeenCalledTimes(1))
    expect(mocks.fetchWithCsrf).not.toHaveBeenCalled()

    mocks.confirmAsync.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByText('bloklash a'))
    await waitFor(() => expect(screen.queryByText('ochish a')).toBeNull())

    conversations = [{ ...conversation('a', 'm-a'), blockedAt: '2026-10-01T11:00:00.000Z' }]
    fireEvent.click(screen.getByText('bloklanganlar'))
    fireEvent.click(await screen.findByText('blokdan chiqarish a'))
    await waitFor(() =>
      expect(mocks.fetchWithCsrf).toHaveBeenLastCalledWith(
        '/api/inbox/conversations/a',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ action: 'unblock' }) })
      )
    )
    expect(requests.some((url) => url.searchParams.get('blockedOnly') === 'true')).toBe(true)
    expect(mocks.confirmAsync).toHaveBeenCalledTimes(2)

    // Tugma qayta bosilsa oddiy ro'yxatga qaytadi
    requests = []
    fireEvent.click(screen.getByText('bloklanganlar'))
    await waitFor(() => {
      const lists = requests.filter((url) => url.pathname === '/api/inbox/conversations')
      expect(lists.at(-1)?.searchParams.get('blockedOnly')).toBeNull()
      expect(lists.length).toBeGreaterThan(0)
    })
  })

  it('returns to the unread tab when the blocked view is closed', async () => {
    renderInbox()
    const unreadTab = await screen.findByRole('button', { name: "o'qilmaganlar" })
    const lastList = () => requests.filter((url) => url.pathname === '/api/inbox/conversations').at(-1)?.searchParams

    fireEvent.click(unreadTab)
    await waitFor(() => expect(lastList()?.get('unreadOnly')).toBe('true'))

    fireEvent.click(screen.getByText('bloklanganlar'))
    await waitFor(() => expect(lastList()?.get('blockedOnly')).toBe('true'))
    expect(lastList()?.get('unreadOnly')).toBeNull()
    expect(unreadTab.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByText('bloklanganlar'))
    await waitFor(() => expect(lastList()?.get('unreadOnly')).toBe('true'))
    expect(unreadTab.getAttribute('aria-pressed')).toBe('true')
  })

  it('loads a new message into the open chat when only polling reports it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderInbox()
    await open('a')
    await screen.findByText('salom a')

    messages.a = [...messages.a, message('m-a2', 'yangi xabar')]
    conversations = [conversation('a', 'm-a2', 1), conversation('b', 'm-b')]
    await act(async () => { await vi.advanceTimersByTimeAsync(7000) })

    expect(await screen.findByText('yangi xabar')).toBeTruthy()
    expect(screen.getByText("o'qilmagan a: 1")).toBeTruthy()
  })

  it('keeps an opened chat unread until the operator marks it as read', async () => {
    conversations = [conversation('a', 'm-a', 2), conversation('b', 'm-b')]
    renderInbox()
    await open('b')
    await screen.findByText('salom b')
    expect(screen.queryByText("o'qildi")).toBeNull()

    await open('a')
    await screen.findByText('salom a')
    await receive('a', message('m-a2', 'yangi xabar'))
    expect(await screen.findByText("o'qilmagan a: 3")).toBeTruthy()
    expect(mocks.fetchWithCsrf).not.toHaveBeenCalled()

    conversations = [conversation('a', 'm-a2'), conversation('b', 'm-b')]
    fireEvent.click(screen.getByText("o'qildi"))
    expect(await screen.findByText("o'qilmagan a: 0")).toBeTruthy()
    expect(mocks.fetchWithCsrf).toHaveBeenCalledWith('/api/inbox/conversations/a/read', expect.anything())
    expect(screen.queryByText("o'qildi")).toBeNull()
  })

  it('does not offer to mark a chat as read without the right to edit', async () => {
    conversations = [conversation('a', 'm-a', 2)]
    permissions = { inbox: { edit: false } }
    renderInbox()
    await open('a')
    await screen.findByText('salom a')
    await waitFor(() => expect(screen.queryByText("o'qildi")).toBeNull())
  })

  it('shows the client message that arrived between two polls just before the operator replied', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderInbox()
    await open('a')
    await screen.findByText('salom a')

    const sent = { ...message('m-out', 'javobim'), direction: 'out' }
    messages.a = [...messages.a, message('m-a2', 'oraliqdagi xabar'), sent]
    conversations = [conversation('a', 'm-out'), conversation('b', 'm-b')]
    mocks.fetchWithCsrf.mockResolvedValueOnce(json({ messages: [sent] }))
    type('javobim')
    fireEvent.click(screen.getByText('yuborish'))
    await act(async () => { await vi.advanceTimersByTimeAsync(7000) })

    expect(await screen.findByText('oraliqdagi xabar')).toBeTruthy()
    expect(screen.getAllByText('javobim', { selector: 'li' })).toHaveLength(1)
  })

  it('inserts a template with the client data filled in, never the raw variables', async () => {
    renderInbox()
    await open('a')
    mocks.fetchWithCsrf.mockResolvedValueOnce(json({ error: 'xato' }, 500))
    fireEvent.click(await screen.findByText('shablon'))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled())
    expect(reply().value).toBe('')

    mocks.fetchWithCsrf.mockResolvedValueOnce(json({ rendered: 'Salom Mijoz a' }))
    fireEvent.click(screen.getByText('shablon'))
    await waitFor(() => expect(reply().value).toBe('Salom Mijoz a'))
    expect(mocks.fetchWithCsrf).toHaveBeenLastCalledWith(
      '/api/inbox-templates/render',
      expect.objectContaining({ body: JSON.stringify({ templateId: 't-1', contactId: 'contact-a' }) })
    )
  })

  it('opens the chat of a notification link even when it is not in the loaded list', async () => {
    unlisted = conversation('uzoq', 'm-u', 2)
    messages.uzoq = [message('m-u', 'salom uzoq')]
    mocks.search.value = new URLSearchParams('id=uzoq')
    renderInbox()

    expect(await screen.findByText('salom uzoq')).toBeTruthy()
    expect(await screen.findByText('Mijoz uzoq', { selector: 'h2' })).toBeTruthy()
    expect(mocks.router.replace).toHaveBeenCalledWith('/inbox')

    // The chat is not in the list, so only the open copy can show that it was read.
    fireEvent.click(screen.getByText("o'qildi"))
    await waitFor(() => expect(screen.queryByText("o'qildi")).toBeNull())
    expect(mocks.fetchWithCsrf).toHaveBeenCalledWith('/api/inbox/conversations/uzoq/read', expect.anything())
  })

  it('says so when the linked chat does not exist or is not allowed', async () => {
    failingChat = 'yoq'
    mocks.search.value = new URLSearchParams('id=yoq')
    renderInbox()

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Chat topilmadi yoki unga ruxsatingiz yo'q"))
    expect(await screen.findByText('ochish a')).toBeTruthy()
  })

  it('notifies about the open chat while the tab is hidden and keeps it unread when the tab is back', async () => {
    renderInbox()
    await open('a')
    await screen.findByText('salom a')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setTabHidden(true)

    await receive('a', message('m-a2', 'yangi xabar'))
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    expect(mocks.sound.showBrowserNotification).toHaveBeenCalledWith('Mijoz a', 'yangi xabar', expect.any(Function), 'a')

    setTabHidden(false)
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.getByText("o'qilmagan a: 1")).toBeTruthy()
    expect(mocks.fetchWithCsrf).not.toHaveBeenCalledWith('/api/inbox/conversations/a/read', expect.anything())
  })

  it('stays silent about a message in a blocked chat', async () => {
    renderInbox()
    await screen.findByText('ochish a')

    await receive('bloklangan', message('m-x', 'spam'), { muted: true })
    expect(mocks.sound.playNotificationSound).not.toHaveBeenCalled()

    await receive('b', message('m-b2', 'savol'))
    expect(mocks.sound.playNotificationSound).toHaveBeenCalledWith('b')
  })

  it('hides what the role may not do with a chat', async () => {
    permissions = { inbox: { create: false, edit: false, delete: false } }
    renderInbox()
    await open('a')
    await screen.findByText('salom a')

    await waitFor(() => expect(screen.queryByText("o'chirish a")).toBeNull())
    expect(screen.queryByText("bog'lash")).toBeNull()
    expect(screen.queryByText('yuborish')).toBeNull()
  })

  it('shows why a chat could not be deleted', async () => {
    mocks.confirmAsync.mockResolvedValueOnce(true)
    mocks.fetchWithCsrf.mockResolvedValueOnce(json({ error: "Ruxsat yo'q" }, 403))
    renderInbox()
    fireEvent.click(await screen.findByText("o'chirish a"))

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Ruxsat yo'q"))
    expect(screen.getByText('ochish a')).toBeTruthy()
  })

  it('searches on the server and keeps the source filter while loading', async () => {
    renderInbox()
    await screen.findByText('ochish a')
    fireEvent.click(screen.getByText('manba all'))
    await screen.findByText('ochish a')
    conversations = [conversation('eski', 'm-e')]
    fireEvent.change(screen.getByLabelText('qidiruv'), { target: { value: ' 90 123 ' } })

    expect(await screen.findByText('ochish eski')).toBeTruthy()
    const search = requests.find((url) => url.searchParams.get('q') === '90 123')
    expect(search?.searchParams.get('provider')).toBe('telegram')
    expect(screen.getByText('manba telegram')).toBeTruthy()
  })
})
