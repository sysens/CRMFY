import { beforeEach, describe, expect, it, vi } from "vitest"

const contactCreate = vi.fn()

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/queue", () => ({ telegramMediaQueue: { add: vi.fn() } }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: async () => ({ id: "source-1" }) }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: vi.fn() }))
vi.mock("@/lib/server/telegram/redis/publisher", () => ({
  getReadyPublisher: async () => null,
  getPublisher: vi.fn(),
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspace: { findUnique: async () => ({ inboxRoutingMode: "personal" }) },
    channelAccount: {
      findUnique: async () => ({
        id: "acc-1",
        workspaceId: "ws-1",
        userId: "user-1",
        status: "active",
        credentials: { id: "1", firstName: "Ali", username: "ali_operator", phone: "+998901112233" },
        members: [],
        telegramSession: null,
      }),
    },
    contactIdentity: { findUnique: async () => null, findFirst: async () => null },
    contact: { findFirst: async () => null },
    conversation: { findUnique: async () => null, findFirst: async () => null },
    $transaction: async (run: (tx: unknown) => unknown) => run({ contact: { create: contactCreate } }),
  },
}))

const customer = {
  channelAccountId: "acc-1",
  workspaceId: "ws-1",
  chatId: "42",
  messageId: 1,
  text: "Assalomu alaykum",
  fromId: "42",
  isOutgoing: false,
  isHistory: true,
  timestamp: 1_760_000_000_000,
  firstName: "Ali",
  avatarUrl: "https://cdn.test/ali.jpg",
}

async function createdContact(profile: Record<string, unknown>) {
  const { handleIncomingTelegramMessage } = await import("@/lib/server/telegram/messaging/receiver")
  // Only the contact matters here: stop right after it.
  contactCreate.mockRejectedValue(new Error("stop"))
  await expect(handleIncomingTelegramMessage({ ...customer, ...profile } as never)).rejects.toThrow("stop")
  return contactCreate.mock.calls[0]?.[0].data as Record<string, unknown>
}

describe("telegram contact profile", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("keeps the profile of a customer who has the operator's first name", async () => {
    expect(await createdContact({ username: "ali_client", phone: "+998907654321" })).toMatchObject({
      name: "Ali",
      avatarUrl: "https://cdn.test/ali.jpg",
      phone: "+998907654321",
    })
  }, 30_000)

  it.each([{ username: "@Ali_Operator" }, { phone: "998901112233" }])(
    "ignores the operator's own profile (%j)",
    async (own) => {
      expect(await createdContact(own)).toMatchObject({ name: "Telegram 42", avatarUrl: undefined, phone: undefined })
    },
    30_000
  )
})
