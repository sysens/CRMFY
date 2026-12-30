import { beforeEach, describe, expect, it, vi } from "vitest"

const { ensureLeadForConversation, transaction } = vi.hoisted(() => ({
  ensureLeadForConversation: vi.fn(),
  transaction: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: { $transaction: transaction, channelAccount: { findFirst: vi.fn(async () => ({ status: "connected" })) } },
}))
vi.mock("@/lib/server/redis", () => ({ redis: { set: vi.fn(async () => "OK"), eval: vi.fn(async () => 1) } }))
vi.mock("@/lib/server/queue", () => ({ createQueue: vi.fn(() => ({ add: vi.fn() })), createWorker: vi.fn() }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({
  broadcastRealtime: vi.fn(async () => {}),
  broadcastToWorkspace: vi.fn(async () => {}),
}))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn(async () => {}) }))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({ logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() } }))
vi.mock("@/lib/server/inbox/read-state", () => ({ resetConversationUnreadCountByConversationId: vi.fn() }))
vi.mock("@/lib/server/inbox/conversation-sla", () => ({ startConversationSla: vi.fn(), stopConversationSla: vi.fn() }))
vi.mock("@/lib/server/media-storage", () => ({ uploadRemoteMediaToR2: vi.fn() }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation }))

import { processInboundMessage } from "@/lib/server/inbound"
import { processTikTokWebhook } from "@/lib/server/tiktok-client"

const savedMessage = { id: "message-1", text: "Salom" }
const expected = { workspaceId: "ws-1", conversationId: "conv-1", contactId: "contact-1" }

describe("inbound channels hand new chats to the inbox lead bridge", () => {
  beforeEach(() => vi.clearAllMocks())

  it("queued inbound messages", async () => {
    transaction.mockResolvedValue({ conversationId: "conv-1", contactId: "contact-1", savedMessage })

    await processInboundMessage({ workspaceId: "ws-1", channelAccountId: "acc-1", provider: "email", externalChatId: "42", text: "Salom" } as never)

    expect(ensureLeadForConversation).toHaveBeenCalledWith(expect.objectContaining(expected))
  })

  it("TikTok: only for the customer's messages, not for our own replies", async () => {
    transaction.mockResolvedValue({ conversation: { id: "conv-1" }, contactId: "contact-1", savedMessage })
    const event = (name: string, from: string, to: string) => ({
      event: name,
      user_openid: "business",
      content: JSON.stringify({
        from_user: { id: from },
        to_user: { id: to },
        conversation_id: "tt-conv-1",
        message_id: "m-1",
        type: "text",
        text: { body: "Salom" },
      }),
    })

    await processTikTokWebhook("ws-1", "acc-1", event("im_send_msg", "business", "customer"), "business")
    expect(transaction).toHaveBeenCalledOnce()
    expect(ensureLeadForConversation).not.toHaveBeenCalled()

    await processTikTokWebhook("ws-1", "acc-1", event("im_receive_msg", "customer", "business"), "business")
    expect(ensureLeadForConversation).toHaveBeenCalledWith(expect.objectContaining({ ...expected, provider: "tiktok" }))
  })
})
