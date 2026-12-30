import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findForUser: vi.fn(),
  findByPhone: vi.fn(),
  findById: vi.fn(),
  link: vi.fn(),
  merge: vi.fn(),
  sendPhoneCode: vi.fn(),
  signInWithCode: vi.fn(),
  signInWith2FA: vi.fn(),
  accountCreate: vi.fn(),
  accountUpdate: vi.fn(),
  accountUpdateMany: vi.fn(),
  sessionFind: vi.fn(),
  sessionUpdate: vi.fn(),
  sessionUpsert: vi.fn(),
  conversationCount: vi.fn(),
  redisGet: vi.fn(async (): Promise<string | null> => null),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/redis", () => ({ redis: { get: mocks.redisGet, set: vi.fn(), del: vi.fn() } }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/crypto", () => ({ encryptSecret: (value: string) => value }))
vi.mock("@/lib/server/telegram/crypto", () => ({
  encryptTelegramSession: (value: string) => `enc:${value}`,
  decryptTelegramSession: (value: string) => value.replace(/^enc:/, ""),
}))
vi.mock("@/lib/server/telegram", () => ({
  createTelegramClient: async () => ({ sessionId: "auth-1" }),
  sendPhoneCode: mocks.sendPhoneCode,
  signInWithCode: mocks.signInWithCode,
  signInWith2FA: mocks.signInWith2FA,
  getSessionString: () => "session",
  activateTelegramClient: async () => null,
}))
vi.mock("@/lib/server/telegram-accounts", () => ({
  findTelegramAccountForUser: mocks.findForUser,
  findWorkspaceTelegramAccountByPhone: mocks.findByPhone,
  findTelegramAccountByIdForUser: mocks.findById,
  linkTelegramAccountToUser: mocks.link,
  mergeTelegramChannelAccountDuplicates: mocks.merge,
  normalizeTelegramPhone: (phone: string) => phone.replace(/\D/g, ""),
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      create: mocks.accountCreate,
      update: mocks.accountUpdate,
      updateMany: mocks.accountUpdateMany,
      findUnique: async () => null,
    },
    telegramSession: {
      findUnique: mocks.sessionFind,
      update: mocks.sessionUpdate,
      updateMany: mocks.sessionUpdate,
      upsert: mocks.sessionUpsert,
    },
    conversation: { count: mocks.conversationCount },
    $transaction: async (steps: Promise<unknown>[]) => Promise.all(steps),
  },
}))

const PHONE = "+998901112233"

function account(id: string, options: { owner?: string | null; status?: string; phone?: string } = {}) {
  return {
    id,
    userId: options.owner ?? null,
    status: options.status ?? "disconnected",
    credentials: { authSessionId: "auth-1" },
    members: options.owner ? [{ userId: options.owner }] : [],
    telegramSession: {
      phone: options.phone ?? PHONE,
      phoneCodeHash: "hash",
      sessionString: "session",
      status: options.status ?? "disconnected",
    },
  }
}

async function sendCode(canUseColleagueAccount = false) {
  const { handleSendCode } = await import("@/lib/server/telegram/auth/handlers/send-code")
  return handleSendCode({ phone: PHONE, workspaceId: "ws-1", userId: "me", canUseColleagueAccount })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("TELEGRAM_API_ID", "1")
  vi.stubEnv("TELEGRAM_API_HASH", "hash")
  mocks.findForUser.mockResolvedValue(null)
  mocks.findByPhone.mockResolvedValue(null)
  mocks.conversationCount.mockResolvedValue(0)
  mocks.sendPhoneCode.mockResolvedValue({ phoneCodeHash: "hash", isCodeViaApp: true })
  mocks.accountCreate.mockResolvedValue({ id: "new" })
  mocks.accountUpdate.mockImplementation(async ({ where }: { where: { id: string } }) => ({ id: where.id }))
})

describe("telegram send code", () => {
  it("links a colleague's connected number only for a settings editor", async () => {
    mocks.findByPhone.mockResolvedValue(account("theirs", { owner: "colleague", status: "active" }))

    await expect(sendCode()).resolves.toMatchObject({ success: false, status: 409 })
    expect(mocks.link).not.toHaveBeenCalled()
    expect(mocks.sendPhoneCode).not.toHaveBeenCalled()

    await expect(sendCode(true)).resolves.toMatchObject({ success: true, channelAccountId: "theirs" })
    expect(mocks.link).toHaveBeenCalledWith("ws-1", "me", "theirs", "me")
  })

  it.each(["colleague", null])("does not touch a disconnected account of %s before the code is verified", async (owner) => {
    mocks.findByPhone.mockResolvedValue(account("theirs", { owner }))

    await expect(sendCode()).resolves.toMatchObject({ success: true, channelAccountId: "new" })
    expect(mocks.accountUpdate).not.toHaveBeenCalled()
    expect(mocks.link).toHaveBeenCalledWith("ws-1", "me", "new", "me")
    expect(mocks.sessionUpsert.mock.calls[0]?.[0].create).toMatchObject({ phoneNormalized: null })
  })

  it("lets a settings editor reconnect a disconnected account directly", async () => {
    mocks.findByPhone.mockResolvedValue(account("theirs", { owner: "colleague" }))
    mocks.conversationCount.mockResolvedValue(5)

    await expect(sendCode(true)).resolves.toMatchObject({ success: true, channelAccountId: "theirs" })
    expect(mocks.sessionUpsert.mock.calls[0]?.[0].update).toMatchObject({ phoneNormalized: "998901112233" })
  })

  it("does not put a settings editor on a colleague's login that was never finished", async () => {
    mocks.findByPhone.mockResolvedValue(account("theirs", { owner: "colleague" }))

    await expect(sendCode(true)).resolves.toMatchObject({ success: true, channelAccountId: "new" })
    expect(mocks.accountUpdate).not.toHaveBeenCalled()
    expect(mocks.sessionUpsert.mock.calls[0]?.[0].create).toMatchObject({ phoneNormalized: null })
  })

  it.each([
    { name: "reuses the account of the same phone", phone: PHONE, chats: 5, expected: "mine" },
    { name: "keeps chats of another phone on their own account", phone: "+998900000000", chats: 5, expected: "new" },
    { name: "reuses an account of another phone that has no chats", phone: "+998900000000", chats: 0, expected: "mine" },
  ])("$name", async ({ phone, chats, expected }) => {
    mocks.findForUser.mockResolvedValue(account("mine", { owner: "me", phone }))
    mocks.conversationCount.mockResolvedValue(chats)

    await expect(sendCode()).resolves.toMatchObject({ success: true, channelAccountId: expected })
    expect(mocks.sessionUpsert.mock.calls[0]?.[0].create).toMatchObject({ phoneNormalized: "998901112233" })
  })

  it.each([
    { phone: PHONE, expected: { success: true, step: "connected", channelAccountId: "mine" } },
    { phone: "+998900000000", expected: { success: false, status: 409 } },
  ])("keeps the user's live account $phone connected", async ({ phone, expected }) => {
    mocks.findForUser.mockResolvedValue({
      ...account("mine", { owner: "me", phone, status: "active" }),
      telegramSession: { phone, status: "connected" },
    })

    await expect(sendCode()).resolves.toMatchObject(expected)
    expect(mocks.sendPhoneCode).not.toHaveBeenCalled()
    expect(mocks.accountUpdate).not.toHaveBeenCalled()
  })

  it("waits for a colleague's login only while its code is still valid", async () => {
    const pending = account("theirs", { owner: "colleague", status: "pending_code" })
    const startedMinutesAgo = (minutes: number) => ({
      ...pending,
      telegramSession: { ...pending.telegramSession, updatedAt: new Date(Date.now() - minutes * 60_000) },
    })

    mocks.findByPhone.mockResolvedValue(startedMinutesAgo(5))
    await expect(sendCode()).resolves.toMatchObject({ success: false, status: 409 })

    mocks.findByPhone.mockResolvedValue(startedMinutesAgo(11))
    await expect(sendCode()).resolves.toMatchObject({ success: true, channelAccountId: "new" })
    expect(mocks.sessionUpsert.mock.calls[0]?.[0].create).toMatchObject({ phoneNormalized: null })
  })
})

describe("telegram cancel login", () => {
  it.each([
    { name: "ends an unfinished login", pendingRows: 1, sessionUpdates: 1 },
    { name: "leaves a login that has just finished connected", pendingRows: 0, sessionUpdates: 0 },
  ])("$name", async ({ pendingRows, sessionUpdates }) => {
    mocks.accountUpdateMany.mockResolvedValue({ count: pendingRows })
    const { abandonPendingTelegramLogin } = await import("@/lib/server/telegram/auth/handlers/utils")

    await abandonPendingTelegramLogin("mine")

    const status = { in: ["pending_code", "pending_2fa"] }
    expect(mocks.accountUpdateMany).toHaveBeenCalledWith({
      where: { id: "mine", status },
      data: { status: "disconnected" },
    })
    expect(mocks.sessionUpdate).toHaveBeenCalledTimes(sessionUpdates)
  })

  it("asks telegram-service to close the connection and does not mind when it is down", async () => {
    vi.stubEnv("TELEGRAM_SERVICE_API_KEY", "key")
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => { throw new TypeError("fetch failed") })
    vi.stubGlobal("fetch", fetchMock)
    mocks.accountUpdateMany.mockResolvedValue({ count: 1 })
    mocks.redisGet.mockResolvedValueOnce("auth-1")
    const { abandonPendingTelegramLogin } = await import("@/lib/server/telegram/auth/handlers/utils")

    await expect(abandonPendingTelegramLogin("mine")).resolves.toBeUndefined()
    vi.unstubAllGlobals()

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1].body))).toEqual({ action: "cancel", sessionId: "auth-1" })
  })
})

describe("telegram auth service call", () => {
  it("passes the wait of a rate limit on to the countdown", async () => {
    vi.stubEnv("TELEGRAM_SERVICE_API_KEY", "key")
    const error = "Juda ko'p so'rov. 40 soniyadan keyin qayta urinib ko'ring."
    vi.stubGlobal("fetch", vi.fn(async () =>
      Response.json({ success: false, error, code: "FLOOD_WAIT", waitSeconds: 40 }, { status: 500 })
    ))
    const real = await vi.importActual<typeof import("@/lib/server/telegram/auth/phone-auth")>(
      "@/lib/server/telegram/auth/phone-auth"
    )
    mocks.sendPhoneCode.mockImplementation(real.sendPhoneCode)

    const result = await sendCode()
    vi.unstubAllGlobals()

    expect(result).toMatchObject({ success: false, error, waitSeconds: 40 })
  })

  it.each([
    { name: "is down", answer: async () => { throw new TypeError("fetch failed") } },
    { name: "does not answer in time", answer: async () => { throw new DOMException("The operation timed out", "TimeoutError") } },
    { name: "answers with something else", answer: async () => new Response("<html>", { status: 502 }) },
  ])("explains what to do when telegram-service $name", async ({ answer }) => {
    vi.stubEnv("TELEGRAM_SERVICE_API_KEY", "key")
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit): Promise<Response> => answer())
    vi.stubGlobal("fetch", fetchMock)
    const real = await vi.importActual<typeof import("@/lib/server/telegram/auth/phone-auth")>(
      "@/lib/server/telegram/auth/phone-auth"
    )
    mocks.sendPhoneCode.mockImplementation(real.sendPhoneCode)

    const result = await sendCode()
    vi.unstubAllGlobals()

    expect(result).toMatchObject({ success: false, status: 503 })
    expect(result.error).toContain("Telegram servisi javob bermadi")
    // The code and password steps show the text of this error as it is.
    await expect(mocks.sendPhoneCode.mock.results[0]?.value).rejects.toThrow("Telegram servisi javob bermadi")
    expect(fetchMock.mock.calls[0]?.[1].signal).toBeInstanceOf(AbortSignal)
  })

  it("sends the 2FA session encrypted and keeps the error code of the service", async () => {
    vi.stubEnv("TELEGRAM_SERVICE_API_KEY", "key")
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ success: false, error: "Telegram sessiyasi yaroqsiz.", code: "AUTH_KEY_UNREGISTERED" }, { status: 500 })
    )
    vi.stubGlobal("fetch", fetchMock)
    const { signInWith2FA } = await import("@/lib/server/telegram/auth/two-factor-auth")
    const { isTelegramLoginLost } = await import("@/lib/server/telegram/auth/handlers/utils")

    const error = await signInWith2FA({ sessionId: "auth-1", phone: PHONE, sessionString: "session" }, " secret ").catch(
      (reason: unknown) => reason
    )
    vi.unstubAllGlobals()

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1].body))).toMatchObject({
      sessionString: "enc:session",
      password: " secret ",
    })
    expect(isTelegramLoginLost(error as Error)).toBe(true)
  })
})

describe("telegram verify", () => {
  const profile = { id: "7", username: "ali", firstName: "Ali" }
  const connectedSession = {
    status: "connected",
    connectedUserId: "7",
    connectedUsername: "ali",
    connectedFirstName: "Ali",
  }
  const input = { workspaceId: "ws-1", userId: "me", channelAccountId: "mine" }

  async function verifyCode() {
    const { handleVerifyCode } = await import("@/lib/server/telegram/auth/handlers/verify-code")
    return handleVerifyCode({ ...input, code: "12345" })
  }
  async function verify2FA() {
    const { handleVerify2FA } = await import("@/lib/server/telegram/auth/handlers/verify-2fa")
    return handleVerify2FA({ ...input, password: "secret" })
  }

  it.each([{ verify: verifyCode }, { verify: verify2FA }])("reports a finished login instead of resetting it", async ({ verify }) => {
    mocks.findById.mockResolvedValue(account("mine", { owner: "me", status: "connected" }))
    mocks.sessionFind.mockResolvedValue(connectedSession)

    await expect(verify()).resolves.toEqual({ success: true, step: "connected", user: profile })
    expect(mocks.sessionUpdate).not.toHaveBeenCalled()
    expect(mocks.accountUpdate).not.toHaveBeenCalled()
  })

  it.each([
    { verify: verifyCode, pending: "pending_code", signIn: mocks.signInWithCode },
    { verify: verify2FA, pending: "pending_2fa", signIn: mocks.signInWith2FA },
  ])("$pending: a parallel request that already connected wins over the late error", async ({ verify, pending, signIn }) => {
    mocks.findById.mockResolvedValue(account("mine", { owner: "me", status: pending }))
    mocks.sessionFind.mockResolvedValue(connectedSession)
    signIn.mockRejectedValue(new Error("AUTH_KEY_UNREGISTERED"))

    await expect(verify()).resolves.toMatchObject({ success: true, step: "connected" })
    expect(mocks.sessionUpdate).not.toHaveBeenCalled()
  })

  it("starts over when telegram-service no longer holds the login", async () => {
    mocks.findById.mockResolvedValue(account("mine", { owner: "me", status: "pending_code" }))
    mocks.sessionFind.mockResolvedValue({ status: "pending_code" })
    mocks.signInWithCode.mockRejectedValue(new Error("SESSION_EXPIRED"))

    await expect(verifyCode()).resolves.toMatchObject({ success: false, reset: true })
  })

  it("continues with the password step when the code was already accepted", async () => {
    mocks.findById.mockResolvedValue(account("mine", { owner: "me", status: "pending_2fa" }))

    await expect(verifyCode()).resolves.toMatchObject({ success: true, step: "need_2fa", channelAccountId: "mine" })
    expect(mocks.signInWithCode).not.toHaveBeenCalled()
  })

  it.each([
    { verify: verifyCode, pending: "pending_code", signIn: mocks.signInWithCode },
    { verify: verify2FA, pending: "pending_2fa", signIn: mocks.signInWith2FA },
  ])("$pending: merges the old account before it takes over its phone", async ({ verify, pending, signIn }) => {
    mocks.findById.mockResolvedValue(account("mine", { owner: "me", status: pending }))
    signIn.mockResolvedValue(profile)

    await expect(verify()).resolves.toMatchObject({ success: true, step: "connected" })
    expect(mocks.merge).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      keepChannelAccountId: "mine",
      externalId: "7",
      phoneNormalized: "998901112233",
    })
    expect(mocks.sessionUpdate.mock.calls[0]?.[0].data).toMatchObject({
      status: "connected",
      phoneNormalized: "998901112233",
    })
    expect(mocks.merge.mock.invocationCallOrder[0]).toBeLessThan(mocks.sessionUpdate.mock.invocationCallOrder[0] ?? 0)
  })
})
