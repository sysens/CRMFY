import { afterEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ getUpdates: vi.fn(), sendMessage: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/monitoring/telegram-bot-api", () => ({
  getTelegramBotUpdates: mocks.getUpdates,
  sendTelegramBotMessage: mocks.sendMessage,
  answerTelegramCallbackQuery: vi.fn(),
  editTelegramBotMessage: vi.fn(),
}))
vi.mock("@/lib/server/monitoring/integration-status.service", () => ({ getMonitoringProviderButtons: () => [] }))
vi.mock("@/lib/server/monitoring/telegram-bot-config", () => ({
  readTelegramMonitoringBotConfig: () => ({ authorizedChatIds: ["-1"] }),
  isTelegramMonitoringChatAuthorized: () => true,
}))

import { startTelegramMonitoringBot, stopTelegramMonitoringBot } from "@/workers/telegram-monitoring-bot.worker"

afterEach(() => stopTelegramMonitoringBot())

it("answers a command that carries the bot's name, as Telegram sends it in groups", async () => {
  const texts = ["/start@crmfy_bot", "/STATUS@crmfy_bot", "hello@crmfy_bot"]
  mocks.getUpdates
    .mockResolvedValueOnce(texts.map((text, index) => ({ update_id: index, message: { text, chat: { id: -1 } } })))
    .mockReturnValue(new Promise(() => {}))

  startTelegramMonitoringBot()
  await vi.waitFor(() => expect(mocks.getUpdates).toHaveBeenCalledTimes(2))

  expect(mocks.sendMessage).toHaveBeenCalledTimes(2)
})
