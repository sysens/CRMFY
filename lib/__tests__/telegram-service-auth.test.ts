import type { Redis } from "ioredis"
import { Api, TelegramClient } from "telegram"
import { FloodWaitError } from "telegram/errors"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const prismaMock = vi.hoisted(() => ({ telegramSession: { findUnique: vi.fn() } }))
vi.mock("../../telegram-service/config", () => ({ API_ID: 1, API_HASH: "hash", prisma: prismaMock }))
vi.mock("../../telegram-service/utils/crypto", () => ({
  encrypt: (value: string) => `enc:${value}`,
  decrypt: (value: string) => value.replace(/^enc:/, ""),
}))
// Nothing here may reach Telegram: the session points to localhost and opening a socket throws.
vi.mock("../../telegram-service/utils/client-options", () => ({
  getTelegramClientOptions: () => ({
    connectionRetries: 1,
    networkSocket: class {
      constructor() {
        throw new Error("network is not allowed in tests")
      }
    },
  }),
}))

const SESSION = `1${Buffer.concat([
  Buffer.from([2, 0, 9]),
  Buffer.from("127.0.0.1"),
  Buffer.from([0, 1]),
  Buffer.alloc(256, 1),
]).toString("base64")}`

const publish = vi.fn(async (_channel: string, _payload: string) => 1)
const publisher = { status: "ready", publish } as unknown as Redis
const answers = () => publish.mock.calls.map((call) => JSON.parse(call[1]) as Record<string, unknown>)

function fakeClient(overrides: Record<string, unknown> = {}) {
  return { connected: true, destroy: vi.fn(async () => {}), invoke: vi.fn(async () => ({})), ...overrides }
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.restoreAllMocks())

describe("telegram-service login", () => {
  async function useTempClient(client: ReturnType<typeof fakeClient>) {
    const { tempClients } = await import("../../telegram-service/state")
    tempClients.set("s-1", client as unknown as TelegramClient)
    return tempClients
  }

  it("tells a wrong number, a banned number and a flood wait apart", async () => {
    const { toSafeError } = await import("../../telegram-service/utils/error-handler")
    const describeError = (error: Error) => toSafeError(error, { log: false })

    expect(describeError(new Error("400: PHONE_NUMBER_INVALID (caused by auth.SendCode)"))).toMatchObject({
      code: "PHONE_NUMBER_INVALID",
      retryable: false,
    })
    expect(describeError(new Error("400: PHONE_NUMBER_BANNED (caused by auth.SendCode)")).code).toBe("PHONE_NUMBER_BANNED")

    const flood = describeError(new FloodWaitError({ request: new Api.auth.LogOut(), capture: 75 }))
    expect(flood).toMatchObject({ code: "FLOOD_WAIT", waitSeconds: 75 })
    expect(flood.message).toContain("75 soniya")
  })

  it("says how long a second code for the same number must wait", async () => {
    const { performAuthAction } = await import("../../telegram-service/handlers/auth")
    const { toSafeError } = await import("../../telegram-service/utils/error-handler")
    const sendCode = vi.fn(async () => ({ phoneCodeHash: "hash", isCodeViaApp: true }))
    await useTempClient(fakeClient({ sendCode }))
    const request = { action: "send-code" as const, sessionId: "s-1", phone: "+998901112233" }

    await expect(performAuthAction(request)).resolves.toMatchObject({ success: true })
    const error = await performAuthAction(request).catch((reason: unknown) => reason)

    const { waitSeconds } = toSafeError(error, { log: false })
    expect(waitSeconds).toBeGreaterThan(25)
    expect(waitSeconds).toBeLessThanOrEqual(30)
    expect(sendCode).toHaveBeenCalledTimes(1)
  })

  it.each([
    { name: "keeps the connection after a wrong code", action: "sign-in", error: "400: PHONE_CODE_INVALID", closed: false },
    { name: "keeps the connection after a wrong password", action: "sign-in-2fa", error: "400: PASSWORD_HASH_INVALID", closed: false },
    { name: "closes the connection when no code was sent", action: "send-code", error: "400: PHONE_NUMBER_INVALID", closed: true },
  ] as const)("$name", async ({ action, error, closed }) => {
    const { handleAuthRequest } = await import("../../telegram-service/handlers/auth")
    const fail = vi.fn(async () => { throw new Error(error) })
    const client = fakeClient({ invoke: fail, sendCode: fail, signInWithPassword: fail })
    const tempClients = await useTempClient(client)

    await handleAuthRequest(publisher, {
      action,
      sessionId: "s-1",
      phone: "+998901110099",
      code: "00000",
      phoneCodeHash: "hash",
      password: "wrong",
    })

    expect(answers().at(-1)).toMatchObject({ sessionId: "s-1", success: false })
    expect(client.destroy).toHaveBeenCalledTimes(closed ? 1 : 0)
    expect(tempClients.has("s-1")).toBe(!closed)
    tempClients.delete("s-1")
  })

  it("closes the connection of a cancelled login", async () => {
    const { performAuthAction } = await import("../../telegram-service/handlers/auth")
    const client = fakeClient()
    const tempClients = await useTempClient(client)

    await expect(performAuthAction({ action: "cancel", sessionId: "s-1" })).resolves.toMatchObject({ success: true })

    expect(client.destroy).toHaveBeenCalledTimes(1)
    expect(tempClients.has("s-1")).toBe(false)
  })

  it("closes the login connection once the session is saved", async () => {
    const { performAuthAction } = await import("../../telegram-service/handlers/auth")
    const client = fakeClient({ getMe: vi.fn(async () => ({ firstName: "Ali" })), session: { save: () => "session" } })
    const tempClients = await useTempClient(client)

    await expect(
      performAuthAction({ action: "sign-in", sessionId: "s-1", phone: "+998901112233", code: "12345", phoneCodeHash: "hash" })
    ).resolves.toMatchObject({ success: true, sessionString: "enc:session", user: { firstName: "Ali" } })

    expect(client.destroy).toHaveBeenCalledTimes(1)
    expect(tempClients.has("s-1")).toBe(false)
  })
})

describe("telegram-service disconnect", () => {
  const request = { channelAccountId: "acc-1", requestId: "r-1", logOut: true }

  it.each([
    { name: "logs out", error: null, success: true },
    { name: "accepts a session Telegram has already ended", error: "401: AUTH_KEY_UNREGISTERED", success: true },
    { name: "reports a log out that failed", error: "ETIMEDOUT", success: false },
  ])("$name and always closes the running client", async ({ error, success }) => {
    const { handleDisconnect } = await import("../../telegram-service/handlers/disconnect")
    const { activeClients } = await import("../../telegram-service/state")
    const client = fakeClient()
    if (error) client.invoke.mockRejectedValue(new Error(error))
    activeClients.set("acc-1", client as unknown as TelegramClient)

    await handleDisconnect(publisher, request)

    expect(client.invoke).toHaveBeenCalledWith(expect.any(Api.auth.LogOut))
    expect(client.destroy).toHaveBeenCalledTimes(1)
    expect(activeClients.has("acc-1")).toBe(false)
    expect(answers()).toMatchObject([{ requestId: "r-1", channelAccountId: "acc-1", success }])
  })

  it("logs out an account that is not running here with its saved session", async () => {
    const { handleDisconnect } = await import("../../telegram-service/handlers/disconnect")
    prismaMock.telegramSession.findUnique.mockResolvedValue({ sessionString: `enc:${SESSION}` })
    vi.spyOn(TelegramClient.prototype, "connect").mockResolvedValue(true)
    const invoke = vi.spyOn(TelegramClient.prototype, "invoke").mockResolvedValue({} as never)
    const destroy = vi.spyOn(TelegramClient.prototype, "destroy").mockResolvedValue(undefined)

    await handleDisconnect(publisher, request)

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(answers()).toMatchObject([{ success: true }])
  })
})
