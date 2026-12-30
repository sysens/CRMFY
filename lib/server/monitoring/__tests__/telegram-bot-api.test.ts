import { afterEach, describe, expect, it, vi } from "vitest"

import { editTelegramBotMessage, sendTelegramBotMessage } from "../telegram-bot-api"

const config = { botToken: "test-token" } as Parameters<typeof sendTelegramBotMessage>[0]

describe("editTelegramBotMessage", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("accepts an unchanged message but reports other errors", async () => {
    let description =
      "Bad Request: message is not modified: specified new message content and reply markup are exactly the same"
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: false, description }, { status: 400 })))

    await expect(editTelegramBotMessage(config, "1", 5, "holat")).resolves.toBeUndefined()

    description = "Bad Request: message to edit not found"
    await expect(editTelegramBotMessage(config, "1", 5, "holat")).rejects.toThrow("not found")
  })
})

describe("sendTelegramBotMessage", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("keeps a truncated message within Telegram's 4096 character limit", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ ok: true, result: { message_id: 1, chat: { id: 1 } } })
    )
    vi.stubGlobal("fetch", fetchMock)

    await sendTelegramBotMessage(config, "1", "a".repeat(5000))

    const { text } = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as { text: string }
    expect(text).toHaveLength(4096)
    expect(text.endsWith("...[davomi kesildi]")).toBe(true)
  })
})
