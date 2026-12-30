import bigInt from "big-integer"
import type { Redis } from "ioredis"
import { Api, TelegramClient } from "telegram"
import { NewMessage, Raw } from "telegram/events"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const prismaMock = {
  channelAccount: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  telegramSession: { update: vi.fn() },
}

vi.mock("../../telegram-service/config", () => ({ API_ID: 1, API_HASH: "hash", prisma: prismaMock }))
vi.mock("../../telegram-service/utils/crypto", () => ({ decrypt: () => SESSION }))
// Nothing here may reach Telegram: the session points to localhost and opening a socket throws.
vi.mock("../../telegram-service/utils/client-options", () => ({
  isTelegramWssEnabled: () => false,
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

const HEALTH_CHECK_MS = 60_000
const authError = () => new Error("401: AUTH_KEY_UNREGISTERED (caused by updates.GetState)")

function createPublisher() {
  return {
    status: "ready",
    publish: vi.fn(async () => 1),
    get: vi.fn(async () => "https://cdn.test/avatar.jpg"),
    setex: vi.fn(async () => "OK"),
  }
}

function publishedTo(publisher: ReturnType<typeof createPublisher>, channel: string) {
  return (publisher.publish.mock.calls as unknown as [string, string][])
    .filter(([name]) => name.endsWith(channel))
    .map(([, payload]) => JSON.parse(payload) as Record<string, unknown>)
}

function channelRow(id: string) {
  return {
    id,
    workspaceId: "ws-1",
    status: "connected",
    telegramSession: { sessionString: "encrypted", status: "connected" },
  }
}

const load = () => import("../../telegram-service/utils/client-connection")

beforeEach(async () => {
  vi.clearAllMocks()
  prismaMock.channelAccount.update.mockResolvedValue({})
  prismaMock.telegramSession.update.mockResolvedValue({})
  const state = await import("../../telegram-service/state")
  state.activeClients.clear()
  state.activatingClients.clear()
  for (const interval of state.healthCheckIntervals.values()) clearInterval(interval)
  state.healthCheckIntervals.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("telegram-service connection", () => {
  it("connect() false qaytarsa yoki osilib qolsa xato beradi", async () => {
    vi.useFakeTimers()
    const { connectClient } = await load()

    const refused = { connected: false, connect: vi.fn(async () => false) } as unknown as TelegramClient
    await expect(connectClient(refused)).rejects.toThrow("ETIMEDOUT")

    const alreadyOnline = { connected: true, connect: vi.fn(async () => false) } as unknown as TelegramClient
    await expect(connectClient(alreadyOnline)).resolves.toBeUndefined()

    const hanging = { connected: false, connect: () => new Promise(() => {}) } as unknown as TelegramClient
    const result = expect(connectClient(hanging, 1_000)).rejects.toThrow("timed out")
    await vi.advanceTimersByTimeAsync(1_000)
    await result
  })

  it("faqat o'z sessiyasi bekor bo'lgan xatoni auth xatosi deb biladi", async () => {
    const { isAuthError } = await import("../../telegram-service/utils/error-handler")
    expect(isAuthError(authError())).toBe(true)
    expect(isAuthError(new Error("401: SESSION_EXPIRED (caused by updates.GetState)"))).toBe(true)
    expect(isAuthError(new Error("401: USER_DEACTIVATED_BAN (caused by updates.GetState)"))).toBe(true)
    expect(isAuthError(new Error("400: INPUT_USER_DEACTIVATED (caused by messages.SendMessage)"))).toBe(false)
    expect(isAuthError(new Error("500: No workers running (caused by updates.GetState)"))).toBe(false)
  })

  it("noma'lum peer uchun dialoglarni bir marta yuklab qayta urinadi", async () => {
    const { resolveInputPeer } = await load()
    const peer = new Api.InputPeerUser({ userId: bigInt(42), accessHash: bigInt(7) })
    let loaded = false
    const client = {
      getInputEntity: vi.fn(async (id: number) => {
        if (id === 42 && loaded) return peer
        throw new Error("Could not find the input entity for {}. Please read the docs")
      }),
      getDialogs: vi.fn(async () => {
        loaded = true
        return []
      }),
    }

    await expect(resolveInputPeer(client as unknown as TelegramClient, 42)).resolves.toBe(peer)
    await expect(resolveInputPeer(client as unknown as TelegramClient, 43)).rejects.toThrow("Could not find")
    expect(client.getDialogs).toHaveBeenCalledTimes(1)
  })
})

describe("telegram-service health check", () => {
  async function start(invoke: () => Promise<unknown>, connected = true) {
    vi.useFakeTimers()
    const { startClientHealthCheck } = await import("../../telegram-service/utils/client-health-check")
    const { activeClients } = await import("../../telegram-service/state")
    const client = {
      connected,
      connect: vi.fn(async () => false),
      destroy: vi.fn(async () => {}),
      invoke: vi.fn(invoke),
    } as unknown as TelegramClient
    activeClients.set("acc-1", client)
    const publisher = createPublisher()
    const catchUp = { markGap: vi.fn(), tick: vi.fn(async () => {}), run: vi.fn(), reportUndelivered: vi.fn() }
    startClientHealthCheck({
      client,
      channelAccountId: "acc-1",
      workspaceId: "ws-1",
      publisher: publisher as unknown as Redis,
      catchUp: catchUp as never,
    })
    await vi.advanceTimersByTimeAsync(HEALTH_CHECK_MS)
    return { activeClients, catchUp, client, publisher }
  }

  it("vaqtinchalik xatoda akkauntni uzmaydi", async () => {
    const { activeClients, publisher } = await start(async () => {
      throw new Error("500: No workers running (caused by updates.GetState)")
    })
    expect(activeClients.has("acc-1")).toBe(true)
    expect(prismaMock.channelAccount.update).not.toHaveBeenCalled()
    expect(publishedTo(publisher, "telegram:session-terminated")).toEqual([])
  })

  it("tarmoq yo'q bo'lsa keyingi tekshiruvni kutadi", async () => {
    const { activeClients, catchUp } = await start(async () => ({}), false)
    expect(activeClients.has("acc-1")).toBe(true)
    expect(catchUp.markGap).toHaveBeenCalledWith("healthcheck-reconnect")
    expect(catchUp.tick).not.toHaveBeenCalled()
  })

  it("sessiya bekor bo'lsa akkauntni uzadi", async () => {
    const { activeClients, client, publisher } = await start(async () => {
      throw authError()
    })
    expect(activeClients.has("acc-1")).toBe(false)
    expect(client.destroy).toHaveBeenCalledTimes(1)
    expect(publishedTo(publisher, "telegram:session-terminated")).toEqual([
      { channelAccountId: "acc-1", workspaceId: "ws-1", reason: "session_revoked" },
    ])
  })
})

describe("telegram-service startup", () => {
  it("ulanmagan akkaunt navbatdagini to'smaydi va keyinroq qayta uriniladi", async () => {
    vi.useFakeTimers()
    const { initializeTelegramClients } = await import("../../telegram-service/clients")
    prismaMock.channelAccount.findMany.mockResolvedValue([channelRow("offline"), channelRow("revoked")])
    vi.spyOn(TelegramClient.prototype, "connect").mockResolvedValueOnce(false).mockResolvedValue(true)
    vi.spyOn(TelegramClient.prototype, "invoke").mockRejectedValue(authError())
    const destroy = vi.spyOn(TelegramClient.prototype, "destroy").mockResolvedValue(undefined)
    const publisher = createPublisher()

    await initializeTelegramClients(publisher as unknown as Redis)

    expect(destroy).toHaveBeenCalledTimes(2)
    expect(publishedTo(publisher, "telegram:session-terminated")).toEqual([
      { channelAccountId: "revoked", workspaceId: "ws-1", reason: "auth_key_unregistered" },
    ])
    expect(prismaMock.channelAccount.update).toHaveBeenCalledTimes(1)
    expect(prismaMock.channelAccount.update).toHaveBeenCalledWith({
      where: { id: "revoked" },
      data: { status: "disconnected" },
    })

    prismaMock.channelAccount.findMany.mockResolvedValue([])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(prismaMock.channelAccount.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { in: ["offline"] } }) })
    )
  })
})

describe("telegram-service activation", () => {
  it.each([
    ["401: SESSION_EXPIRED (caused by updates.GetState)", true],
    ["500: No workers running (caused by updates.GetState)", false],
  ])("%s: CRM sessiya tugaganini vaqtinchalik xatodan ajrata oladi", async (message, dead) => {
    const { handleActivateClient } = await import("../../telegram-service/handlers/activate-client")
    const publisher = createPublisher()
    prismaMock.channelAccount.findUnique.mockResolvedValue(channelRow("acc-1"))
    vi.spyOn(TelegramClient.prototype, "connect").mockResolvedValue(true)
    vi.spyOn(TelegramClient.prototype, "invoke").mockRejectedValue(new Error(message))
    vi.spyOn(TelegramClient.prototype, "destroy").mockResolvedValue(undefined)

    await handleActivateClient(publisher as unknown as Redis, { channelAccountId: "acc-1", requestId: "r-1" })

    expect(publishedTo(publisher, "telegram:activate-response")).toEqual([
      {
        requestId: "r-1",
        channelAccountId: "acc-1",
        success: false,
        error: dead ? `Session not authorized: ${message}` : message,
      },
    ])
    expect(publishedTo(publisher, "telegram:session-terminated")).toHaveLength(dead ? 1 : 0)
    expect(prismaMock.channelAccount.update).toHaveBeenCalledTimes(dead ? 1 : 0)
  })
})

describe("telegram-service new messages", () => {
  function incoming(userId: number, media?: Api.TypeMessageMedia) {
    const sender = new Api.User({ id: bigInt(userId), firstName: "Ali" })
    const message = new Api.Message({
      id: 5,
      peerId: new Api.PeerUser({ userId: bigInt(userId) }),
      date: 1_000,
      message: media ? "" : "Login code: 12345",
      media,
    })
    vi.spyOn(message, "getChat").mockResolvedValue(sender)
    vi.spyOn(message, "getSender").mockResolvedValue(sender)
    return { message }
  }

  async function listen(mode: string) {
    const { handleActivateClient } = await import("../../telegram-service/handlers/activate-client")
    const { initializeTelegramClients } = await import("../../telegram-service/clients")
    const publisher = createPublisher()
    prismaMock.channelAccount.findMany.mockResolvedValue([channelRow("acc-1")])
    prismaMock.channelAccount.findUnique.mockResolvedValue(channelRow("acc-1"))
    vi.spyOn(TelegramClient.prototype, "connect").mockResolvedValue(true)
    vi.spyOn(TelegramClient.prototype, "invoke").mockImplementation(async (request) =>
      request instanceof Api.updates.GetState
        ? new Api.updates.State({ pts: 1, qts: 0, date: 1, seq: 1, unreadCount: 0 })
        : Promise.reject(new Error("not needed"))
    )
    vi.spyOn(TelegramClient.prototype, "getMe").mockResolvedValue(new Api.User({ id: bigInt(1), firstName: "Biz" }) as never)
    vi.spyOn(TelegramClient.prototype, "getEntity").mockResolvedValue(
      new Api.User({ id: bigInt(42), firstName: "Ali" }) as never
    )
    vi.spyOn(TelegramClient.prototype, "getDialogs").mockResolvedValue([] as never)
    const addEventHandler = vi.spyOn(TelegramClient.prototype, "addEventHandler")

    if (mode === "startup") await initializeTelegramClients(publisher as unknown as Redis)
    else await handleActivateClient(publisher as unknown as Redis, { channelAccountId: "acc-1", requestId: "r-1" })
    return { publisher, handlers: addEventHandler.mock.calls }
  }

  it.each(["startup", "activation"])("%s: telefonda o'qilgan chatning qolgan soni CRM'ga boradi", async (mode) => {
    const { publisher, handlers } = await listen(mode)
    const peer = new Api.PeerUser({ userId: bigInt(42) })
    const updates = [
      new Api.UpdateReadHistoryInbox({ peer, maxId: 7, stillUnreadCount: 9, pts: 1, ptsCount: 1 }),
      new Api.UpdateReadHistoryOutbox({ peer, maxId: 8, pts: 2, ptsCount: 1 }),
    ]

    for (const update of updates) {
      for (const [handler, event] of handlers) {
        if (!(event instanceof Raw)) continue
        await event.resolve(undefined as never)
        if (event.filter(update as never)) await handler(update as never)
      }
    }

    const account = { channelAccountId: "acc-1", workspaceId: "ws-1", chatId: "42" }
    expect(publishedTo(publisher, "telegram:message")).toEqual([
      { type: "inbox_read", ...account, maxId: 7, stillUnreadCount: 9, timestamp: expect.any(Number) },
      { type: "read_receipt", ...account, maxId: 8, timestamp: expect.any(Number) },
    ])
  })

  it.each(["startup", "activation"])("%s: Telegramda tahrirlangan xabarning yangi matni CRM'ga boradi", async (mode) => {
    const { publisher, handlers } = await listen(mode)
    const edited = (userId: number, extra: object = {}) =>
      new Api.UpdateEditMessage({
        message: new Api.Message({
          id: 7,
          peerId: new Api.PeerUser({ userId: bigInt(userId) }),
          date: 1_000,
          message: "qancha",
          entities: [new Api.MessageEntityBold({ offset: 0, length: 6 })],
          ...extra,
        }),
        pts: 1,
        ptsCount: 1,
      })
    const updates = [
      edited(42),
      edited(42, { editHide: true }),
      edited(777000),
      edited(42, { peerId: new Api.PeerChat({ chatId: bigInt(9) }) }),
    ]

    for (const update of updates) {
      for (const [handler, event] of handlers) {
        if (!(event instanceof Raw)) continue
        await event.resolve(undefined as never)
        if (event.filter(update as never)) await handler(update as never)
      }
    }

    expect(publishedTo(publisher, "telegram:message")).toEqual([
      {
        type: "message_edited",
        channelAccountId: "acc-1",
        workspaceId: "ws-1",
        chatId: "42",
        messageId: 7,
        text: "**qancha**",
        sentAt: 1_000_000,
      },
    ])
  })

  it.each(["startup", "activation"])("%s: yashirilgan oxirgi faollik vaqti o'ylab topilmaydi", async (mode) => {
    const { publisher, handlers } = await listen(mode)
    const statuses = [new Api.UserStatusRecently({}), new Api.UserStatusOffline({ wasOnline: 1_000 }), new Api.UserStatusOnline({ expires: 1 })]

    for (const status of statuses) {
      const update = new Api.UpdateUserStatus({ userId: bigInt(42), status })
      for (const [handler, event] of handlers) {
        if (!(event instanceof Raw)) continue
        await event.resolve(undefined as never)
        if (event.filter(update as never)) await handler(update as never)
      }
    }

    const account = { type: "user_status", channelAccountId: "acc-1", workspaceId: "ws-1", userId: "42" }
    expect(publishedTo(publisher, "telegram:message")).toEqual([
      { ...account, isOnline: false, lastSeenPeriod: "recently", timestamp: expect.any(Number) },
      { ...account, isOnline: false, lastSeen: 1_000, timestamp: expect.any(Number) },
      { ...account, isOnline: true, lastSeen: 1, timestamp: expect.any(Number) },
    ])
  })

  it("\"session\" so'zi bor Telegram xabarnomasi akkauntni uzmaydi", async () => {
    const { publisher, handlers } = await listen("startup")
    const update = new Api.UpdateServiceNotification({
      type: "AUTH_KEY_NOTICE",
      message: "New login. You can end this session in Settings.",
      media: new Api.MessageMediaEmpty(),
      entities: [],
    })

    for (const [handler, event] of handlers) {
      if (event instanceof Raw && event.filter(update as never)) await handler(update as never)
    }

    expect(publishedTo(publisher, "telegram:session-terminated")).toEqual([])
    expect(prismaMock.channelAccount.update).not.toHaveBeenCalled()
  })

  it.each(["startup", "activation"])("%s: kontakt matn bo'lib keladi, 777000 chati kelmaydi", async (mode) => {
    const { publisher, handlers } = await listen(mode)
    const onMessage = handlers.find(([, event]) => event instanceof NewMessage)?.[0]
    await onMessage?.(incoming(777000) as never)
    expect(publishedTo(publisher, "telegram:message")).toEqual([])

    await onMessage?.(
      incoming(
        42,
        new Api.MessageMediaContact({
          phoneNumber: "998901234567",
          firstName: "Vali",
          lastName: "",
          vcard: "",
          userId: bigInt(0),
        })
      ) as never
    )
    expect(publishedTo(publisher, "telegram:message")).toEqual([
      expect.objectContaining({ chatId: "42", text: "Kontakt: Vali +998901234567" }),
    ])
  })
})
