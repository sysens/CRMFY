import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { flushErrorAlerts, notifyTelegramErrorAlertFromLoggerArgs } from "@/lib/server/error-alerts"

const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }))
const BOT_TOKEN = `1234567890:${"a".repeat(35)}`

async function alertText(...args: Parameters<typeof notifyTelegramErrorAlertFromLoggerArgs>[1]) {
  notifyTelegramErrorAlertFromLoggerArgs("error", args)
  await flushErrorAlerts()
  return (JSON.parse(String(fetchMock.mock.lastCall![1].body)) as { text: string }).text
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production")
  vi.stubEnv("TELEGRAM_ERROR_ALERT_ENABLED", "true")
  vi.stubEnv("TELEGRAM_ERROR_ALERT_BOT_TOKEN", "alert-bot")
  vi.stubEnv("TELEGRAM_ERROR_ALERT_CHAT_IDS", "1")
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it("hides private fields at any depth and keeps what explains the failure", async () => {
  const err = Object.assign(new Error("send failed"), { response: { apiKey: "key-value" }, code: "E1" })

  const text = await alertText(
    {
      err,
      phone: "+998901112233",
      sessionId: "session-value",
      user: { email: "ali@markaz.uz", items: [{ accessToken: "token-value" }] },
      password: null,
      provider: "telegram",
    },
    "hides fields"
  )

  for (const secret of ["key-value", "+998901112233", "session-value", "ali@markaz.uz", "token-value"]) {
    expect(text).not.toContain(secret)
  }
  for (const useful of ["send failed", "E1", "telegram", '"password": null']) expect(text).toContain(useful)
})

it("hides the bot token inside a Telegram address", async () => {
  const err = Object.assign(new Error("unreachable"), { path: `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage` })

  const text = await alertText({ err }, "bot address")

  expect(text).not.toContain(BOT_TOKEN)
  expect(text).toContain("api.telegram.org")
})

it("hides a secret inside JSON text", async () => {
  const text = await alertText({ err: new Error('refused: {"access_token":"tok-value","code":"E7"}') }, "json text")

  expect(text).not.toContain("tok-value")
  expect(text).toContain("E7")
})

it.each(["", "default"])("hides the password of a Redis address with the user name \"%s\"", async (user) => {
  const text = await alertText({ err: new Error(`cannot reach redis://${user}:s3cret-word@cache:6379`) }, `redis address ${user}`)

  expect(text).not.toContain("s3cret-word")
  expect(text).toContain("cache:6379")
})
