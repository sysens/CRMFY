import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  createOutboundMessages: vi.fn(),
  enqueue: vi.fn(),
  isZernio: vi.fn(),
  fillAvatar: vi.fn(),
}))

vi.mock("@/lib/server/app-url", () => ({ getAppUrlBaseForInternalFetch: () => "" }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn() }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/outbound", () => ({ enqueueOutboundMessage: mocks.enqueue }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn(async () => {}) }))
vi.mock("@/lib/server/services/conversation-access", () => ({ assertConversationAccess: vi.fn(async () => true) }))
vi.mock("@/lib/server/telegram/contact-avatar", () => ({ fillTelegramContactAvatar: mocks.fillAvatar }))
vi.mock("@/lib/server/telegram/contact-status", () => ({ requestTelegramUserStatus: vi.fn() }))
vi.mock("@/lib/server/zernio-inbox-actions", () => ({ isZernioInboxAccount: mocks.isZernio }))
vi.mock("@/lib/server/services/conversation.repository", () => ({
  findConversationPermissionRecord: vi.fn(async () => ({
    id: "conv-1",
    firstResponseAt: new Date(),
    assignedUserId: null,
    channelAccount: { provider: "instagram", userId: null, members: [] },
    contact: null,
    lead: null,
  })),
  runConversationTransaction: (handler: (tx: unknown) => Promise<unknown>) => handler({}),
  createOutboundMessages: mocks.createOutboundMessages,
  updateConversationAfterSend: vi.fn(),
  listConversationMessages: vi.fn(async () => []),
  findMessagesByIds: vi.fn(async () => []),
}))

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { conversationMessageService } from "@/lib/server/services/conversation-message.service"
import { findConversationPermissionRecord } from "@/lib/server/services/conversation.repository"

const auth = { workspace: { id: "ws-1" }, user: { id: "u-1" } } as unknown as AuthenticatedContext
const photo = { url: "https://r2.test/uploads/ws-1/a.jpg", mediaType: "image/jpeg" }

describe("sending a file with a caption", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createOutboundMessages.mockImplementation(
      async (input: { text: string; attachments: unknown[] }) => [
        { id: `${input.attachments.length ? "file" : "text"}:${input.text}`, createdAt: new Date() },
      ]
    )
  })

  it.each([
    ["two messages through Zernio, which delivers them separately", "facebook", true, ["file:", "text:Narxlar"]],
    ["two messages on a directly connected Instagram account", "instagram", false, ["file:", "text:Narxlar"]],
    ["one message on other channels", "whatsapp", false, ["file:Narxlar"]],
  ])("makes %s", async (_case, provider, isZernio, expectedIds) => {
    mocks.isZernio.mockReturnValue(isZernio)
    vi.mocked(findConversationPermissionRecord).mockResolvedValueOnce({
      id: "conv-1",
      firstResponseAt: new Date(),
      channelAccount: { provider, userId: null, members: [] },
    } as never)

    const result = await conversationMessageService.sendMessage(
      auth,
      "conv-1",
      { text: "Narxlar", attachments: [photo] },
      "http://localhost"
    )

    expect(result.messages.map((item) => item.id)).toEqual(expectedIds)
    expect(mocks.enqueue.mock.calls.map((call) => call[0].messageId)).toEqual(expectedIds)
  })

  it.each([
    ["telegram", 1024, 1],
    ["telegram", 1025, 2],
    ["whatsapp", 1024, 1],
    ["whatsapp", 1025, 2],
  ])("sends a %s file with %i characters of text as %i message(s)", async (provider, length, count) => {
    mocks.isZernio.mockReturnValue(false)
    vi.mocked(findConversationPermissionRecord).mockResolvedValueOnce({
      id: "conv-1",
      firstResponseAt: new Date(),
      channelAccount: { provider, userId: null, members: [] },
    } as never)
    const text = "a".repeat(length)

    const result = await conversationMessageService.sendMessage(auth, "conv-1", { text, attachments: [photo] }, "")

    expect(result.messages.map((item) => item.id)).toEqual(count === 1 ? [`file:${text}`] : ["file:", `text:${text}`])
  })
})

it.each([
  ["telegram", "contact-1", [["ws-1", "acc-1", "42", "contact-1"]]],
  ["telegram", null, []],
  ["whatsapp", "contact-1", []],
])("asks for a missing profile picture when a chat is opened (%s, contact: %s)", async (provider, contactId, calls) => {
  mocks.fillAvatar.mockClear()
  vi.mocked(findConversationPermissionRecord).mockResolvedValueOnce({
    id: "conv-1",
    externalChatId: "42",
    contactId,
    channelAccount: { id: "acc-1", provider, userId: null, members: [] },
  } as never)

  await conversationMessageService.listMessages(auth, "conv-1", 20)

  expect(mocks.fillAvatar.mock.calls).toEqual(calls)
})

describe("sending a sticker or GIF that Telegram already has", () => {
  const file = "123_-456_cmVm/+=_789"

  it.each([
    ["its own account", "telegram", `tg://acc-1/${file}`, "animation", true],
    ["another account", "telegram", `tg://acc-2/${file}`, "animation", false],
    ["another channel", "whatsapp", `tg://acc-1/${file}`, "animation", false],
    ["a photo of a chat", "telegram", "tg://acc-1/photo_5_-6_cmVm_x", "animation", false],
    ["a file that is not a sticker", "telegram", `tg://acc-1/${file}`, "application/pdf", false],
  ])("with %s", async (_case, provider, url, mediaType, isSent) => {
    vi.clearAllMocks()
    mocks.isZernio.mockReturnValue(false)
    mocks.createOutboundMessages.mockResolvedValue([{ id: "m-1", createdAt: new Date() }])
    vi.mocked(findConversationPermissionRecord).mockResolvedValueOnce({
      id: "conv-1",
      firstResponseAt: new Date(),
      channelAccount: { id: "acc-1", provider, userId: null, members: [] },
    } as never)

    const sending = conversationMessageService.sendMessage(auth, "conv-1", { text: "", attachments: [{ url, mediaType }] }, "")

    if (isSent) await expect(sending).resolves.toMatchObject({ messages: [{ id: "m-1" }] })
    else await expect(sending).rejects.toThrow("yuborib bo'lmaydi")
    expect(mocks.enqueue).toHaveBeenCalledTimes(isSent ? 1 : 0)
  })
})
