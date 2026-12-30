import { beforeEach, describe, expect, it, vi } from "vitest"

const { findMany, tx } = vi.hoisted(() => ({
  findMany: vi.fn(),
  tx: {
    $executeRaw: vi.fn(async (_sql: TemplateStringsArray, ..._values: unknown[]) => 0),
    conversation: { count: vi.fn() },
    channelAccount: { delete: vi.fn() },
  },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: { findMany },
    $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  },
}))

import { mergeTelegramChannelAccountDuplicates } from "@/lib/server/telegram/accounts/merge"

describe("mergeTelegramChannelAccountDuplicates", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findMany.mockResolvedValue([{ id: "old" }])
  })

  it.each([
    { name: "keeps the colleagues of an account that was in use", chats: 3, moved: true },
    { name: "gives no access to a user who never finished the login", chats: 0, moved: false },
  ])("$name", async ({ chats, moved }) => {
    tx.conversation.count.mockResolvedValue(chats)

    await mergeTelegramChannelAccountDuplicates({
      workspaceId: "ws-1",
      keepChannelAccountId: "new",
      phoneNormalized: "998901112233",
    })

    const statements = tx.$executeRaw.mock.calls.map(([sql]) => sql.join("?"))
    expect(statements.some((sql) => sql.includes('UPDATE "ChannelAccountMember"'))).toBe(moved)
    expect(tx.conversation.count).toHaveBeenCalledWith({ where: { workspaceId: "ws-1", channelAccountId: "old" } })
    expect(tx.channelAccount.delete).toHaveBeenCalledWith({ where: { id: "old" } })
  })
})
