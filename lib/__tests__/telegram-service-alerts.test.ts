import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { flushErrorAlerts, notifyTelegramServiceErrorAlert } from "../../telegram-service/utils/error-alerts"

const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }))
const BOT_TOKEN = `1234567890:${"a".repeat(35)}`

async function alertText(...args: Parameters<typeof notifyTelegramServiceErrorAlert>) {
  notifyTelegramServiceErrorAlert(...args)
  await flushErrorAlerts()
  return (JSON.parse(String(fetchMock.mock.lastCall![1].body)) as { text: string }).text
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("NODE_ENV", "production")
  vi.stubEnv("TELEGRAM_ERROR_ALERT_ENABLED", "true")
  vi.stubEnv("TELEGRAM_ERROR_ALERT_BOT_TOKEN", "alert-bot")
  vi.stubEnv("TELEGRAM_ERROR_ALERT_CHAT_IDS", "1")
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it("hides private fields at any depth and keeps what explains the failure", async () => {
  const error = Object.assign(new Error("send failed"), {
    code: "E1",
    request: { apiHash: "hash-value", user: { phone: "+998901112233", sessions: [{ sessionString: "session-value" }] } },
    password: null,
  })

  const text = await alertText("hides fields", [error])

  for (const secret of ["hash-value", "+998901112233", "session-value"]) expect(text).not.toContain(secret)
  for (const useful of ["Error: send failed", "telegram-service-alerts.test.ts", "E1", "password: null"]) {
    expect(text).toContain(useful)
  }
  expect(error.request.apiHash).toBe("hash-value")
})

it.each([
  { name: "the bot token of a Telegram address", secret: BOT_TOKEN, address: `https://api.telegram.org/bot${BOT_TOKEN}/getMe`, host: "api.telegram.org" },
  { name: "the password of a user", secret: "pass-value", address: "redis://default:pass-value@redis.test:6379", host: "redis.test:6379" },
  { name: "the password of an address without a user", secret: "pass-value", address: "redis://:pass-value@redis.test:6379", host: "redis.test:6379" },
  { name: "a password inside JSON text", secret: "pass-value", address: '{"userPassword": "pass-value", "host": "sms.test"}', host: "sms.test" },
])("hides $name", async ({ name, secret, address, host }) => {
  const text = await alertText(name, [new Error(`cannot reach ${address}`)])

  expect(text).not.toContain(secret)
  expect(text).toContain(host)
})

it("still sends the alert when a detail cannot be printed", async () => {
  class Locked {
    #state = "x"
    shown = 1;
    [Symbol.for("nodejs.util.inspect.custom")]() { return this.#state }
  }

  expect(await alertText("cannot print", [new Locked(), "second detail"])).toMatch(/unprintable.*second detail/)
})

it("sends the alert about a crash before the process ends", async () => {
  let crash: (error: Error) => void = () => {}
  vi.spyOn(process, "on").mockImplementation(((event: string, handler: typeof crash) => {
    if (event === "uncaughtException") crash = handler
    return process
  }) as never)
  const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
  vi.spyOn(process.stderr, "write").mockReturnValue(true)
  let delivered: (response: Response) => void = () => {}
  fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => { delivered = resolve }))
  await import("../../telegram-service/utils/crash-handler")

  crash(new Error("boom"))
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  expect(exit).not.toHaveBeenCalled()

  delivered(Response.json({ ok: true }))
  await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1))
})
