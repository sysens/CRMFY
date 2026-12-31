import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import type { Conversation } from '@/lib/types/inbox'
import { MessageInput } from '../MessageInput'
// Emoji oynasi kechiktirib yuklanadi: band kompyuterda birinchi yuklanishi testning kutish vaqtidan oshib ketardi
import '../EmojiPanel'

afterEach(cleanup)

const template = { id: 't-1', name: 'Salomlashish', body: 'Salom {{contact.name}}' }

function renderInput(replyText = '', provider = 'telegram', onSendFile?: (file: File, url?: string) => void) {
  const onReplyChange = vi.fn()
  const onTemplateSelect = vi.fn()
  const view = render(
    <MessageInput
      conversation={{ id: 'a', externalChatId: 'chat-a', contact: null, deal: null, channel: { provider } } as Conversation}
      replyText={replyText}
      onReplyChange={onReplyChange}
      onTemplateSelect={onTemplateSelect}
      onSend={vi.fn()}
      sending={false}
      templates={[template]}
      filteredTemplates={replyText.startsWith('/') ? [template] : []}
      onMarkAsRead={vi.fn()}
      attachments={[]}
      onAddAttachments={vi.fn()}
      onRemoveAttachment={vi.fn()}
      onSendFile={onSendFile}
    />
  )
  return { ...view, onReplyChange, onTemplateSelect }
}

it('offers only files the upload API accepts, and voice messages only where they can be sent', () => {
  const { container } = renderInput()

  expect(container.querySelector('input[type="file"]')?.getAttribute('accept')).toBe('.jpg,.jpeg,.png,.pdf')
  expect(screen.queryByRole('button', { name: 'Ovozli xabar yozish' })).toBeNull()

  cleanup()
  renderInput('', 'telegram', vi.fn())
  expect(screen.getByRole('button', { name: 'Ovozli xabar yozish' })).toBeTruthy()

  cleanup()
  renderInput('Salom', 'telegram', vi.fn())
  expect(screen.queryByRole('button', { name: 'Ovozli xabar yozish' })).toBeNull()
})

it('puts an emoji where the cursor stands and takes a whole emoji back', async () => {
  Element.prototype.scrollIntoView ??= vi.fn()
  const { onReplyChange } = renderInput('Salom dunyo')
  const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Xabar matni' })
  textarea.setSelectionRange(5, 5)
  fireEvent.click(screen.getByRole('button', { name: 'Emoji' }))
  fireEvent.click(await screen.findByRole('button', { name: 'grinning face' }))
  expect(onReplyChange).toHaveBeenLastCalledWith('Salom😀 dunyo')
  expect(screen.queryByRole('tab', { name: 'Stikerlar' })).toBeNull()

  cleanup()
  const second = renderInput('Oila 👨‍👩‍👧')
  fireEvent.click(screen.getByRole('button', { name: 'Emoji' }))
  fireEvent.click(await screen.findByRole('button', { name: "Oxirgi belgini o'chirish" }))
  expect(second.onReplyChange).toHaveBeenLastCalledWith('Oila ')
})

it('says why there is no text field to a role that may not send, but still lets it mark the chat as read', () => {
  const onMarkAsRead = vi.fn()
  render(
    <MessageInput
      conversation={{ id: 'a', externalChatId: 'chat-a', contact: null, deal: null, channel: { provider: 'telegram' } } as Conversation}
      canSend={false}
      replyText=""
      onReplyChange={vi.fn()}
      onTemplateSelect={vi.fn()}
      onSend={vi.fn()}
      sending={false}
      templates={[]}
      filteredTemplates={[]}
      onMarkAsRead={onMarkAsRead}
      attachments={[]}
      onAddAttachments={vi.fn()}
      onRemoveAttachment={vi.fn()}
    />
  )

  expect(screen.getByText("Sizda xabar yuborish huquqi yo'q")).toBeTruthy()
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /O'qildi/ }))
  expect(onMarkAsRead).toHaveBeenCalled()
})

it('adds the location after the text already written', () => {
  const getCurrentPosition = vi.fn((done: (position: unknown) => void) =>
    done({ coords: { latitude: 41.3, longitude: 69.2 } })
  )
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } })
  const { onReplyChange } = renderInput('Manzilimiz')

  fireEvent.click(screen.getByRole('button', { name: /biriktirish/i }))
  fireEvent.click(screen.getByText('Joylashuv'))

  const update = onReplyChange.mock.calls[0][0] as (prev: string) => string
  expect(update('Manzilimiz shu')).toBe('Manzilimiz shu\nJoylashuv: https://www.google.com/maps?q=41.3,69.2')
})

it('hands the chosen template over instead of inserting its raw variables', () => {
  Element.prototype.scrollIntoView ??= vi.fn()
  const { onReplyChange, onTemplateSelect } = renderInput('/sal')

  fireEvent.click(screen.getByText('Salomlashish'))

  expect(onTemplateSelect).toHaveBeenCalledWith(template)
  expect(onReplyChange).not.toHaveBeenCalled()
})

function renderSuggestions(replyText: string, filtered = [template, { id: 't-2', name: 'Salom qayta', body: 'Yana salom' }]) {
  Element.prototype.scrollIntoView ??= vi.fn()
  const onSend = vi.fn()
  const onTemplateSelect = vi.fn()
  render(
    <MessageInput
      conversation={{ id: 'a', externalChatId: 'chat-a', contact: null, deal: null } as Conversation}
      replyText={replyText}
      onReplyChange={vi.fn()}
      onTemplateSelect={onTemplateSelect}
      onSend={onSend}
      sending={false}
      templates={[]}
      filteredTemplates={filtered}
      onMarkAsRead={vi.fn()}
      attachments={[]}
      onAddAttachments={vi.fn()}
      onRemoveAttachment={vi.fn()}
    />
  )
  return { onSend, onTemplateSelect, input: screen.getByRole('textbox') }
}

it('inserts the highlighted template on Enter instead of sending "/sal" to the client', () => {
  const { input, onSend, onTemplateSelect } = renderSuggestions('/sal')

  fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.keyDown(input, { key: 'Enter' })

  expect(onTemplateSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 't-2' }))
  expect(onSend).not.toHaveBeenCalled()
})

it('starts from the first suggestion again when the text changes', () => {
  const { input, onTemplateSelect } = renderSuggestions('/sal')

  fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.change(input, { target: { value: '/salo' } })
  fireEvent.keyDown(input, { key: 'Enter' })

  expect(onTemplateSelect).toHaveBeenCalledWith(template)
})

it('returns the focus to the text after a template is chosen', async () => {
  const { input } = renderSuggestions('/sal')

  fireEvent.click(screen.getByText('Salomlashish'))

  await waitFor(() => expect(document.activeElement).toBe(input))
})

it('sends the text once the suggestions are dismissed or empty', () => {
  const { input, onSend, onTemplateSelect } = renderSuggestions('/sal')
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByText('Salomlashish')).toBeNull()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(onSend).toHaveBeenCalledTimes(1)
  expect(onTemplateSelect).not.toHaveBeenCalled()

  cleanup()
  const plain = renderSuggestions('Salom', [])
  fireEvent.keyDown(plain.input, { key: 'Enter' })
  expect(plain.onSend).toHaveBeenCalledTimes(1)
})

it.each(['sip', 'utel'])('explains why nothing can be sent in a %s chat instead of offering a composer', (provider) => {
  renderInput('', provider)

  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Yuborish' })).toBeNull()
  expect(screen.getByText(/faqat qo'ng'iroqlar tarixi saqlanadi/)).toBeTruthy()
  expect(screen.getByRole('button', { name: /O'qildi deb/ })).toBeTruthy()
})
