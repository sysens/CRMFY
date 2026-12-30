import { expect, it, vi } from "vitest"

const { sendTelegramBotMessage } = vi.hoisted(() => ({ sendTelegramBotMessage: vi.fn(async (..._args: unknown[]) => undefined) }))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    user: { findUnique: async () => ({ id: "user-1", name: "Ali", email: "ali@markaz.uz" }) },
    workspace: { findUnique: async () => ({ id: "ws-1", name: "Markaz" }) },
  },
}))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("../telegram-bot-api", () => ({ sendTelegramBotMessage }))
vi.mock("../telegram-bot-config", () => ({
  readTelegramMonitoringBotConfig: () => ({ botToken: "test-token", authorizedChatIds: ["1"] }),
}))

import { notifyAuthActivity } from "../activity-alerts"

it("leaves the session id out of the sign-in alert", async () => {
  await notifyAuthActivity({ event: "login", userId: "user-1", workspaceId: "ws-1", sessionId: "session-value-1" } as never)

  const sent = JSON.stringify(sendTelegramBotMessage.mock.calls)
  expect(sent).toContain("user-1")
  expect(sent).not.toContain("session-value-1")
})
