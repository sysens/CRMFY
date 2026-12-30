import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Handler = (payload: unknown) => unknown

type FakeSocket = {
  user: { id: string; name?: string } | undefined
  signalRepository: { lidMapping: { getPNForLID: (lid: string) => Promise<string | null> } }
  authState: { keys: { get: (type: string, ids: string[]) => Record<string, string> } }
  ev: {
    on: ReturnType<typeof vi.fn>
    removeAllListeners: ReturnType<typeof vi.fn>
  }
  ws: { on: ReturnType<typeof vi.fn> }
  end: ReturnType<typeof vi.fn>
  logout: ReturnType<typeof vi.fn>
  sendMessage: ReturnType<typeof vi.fn>
  updateMediaMessage: ReturnType<typeof vi.fn>
  profilePictureUrl: ReturnType<typeof vi.fn>
  emit: (event: string, payload: unknown) => void
}

const sockets: FakeSocket[] = []

function createFakeSocket(): FakeSocket {
  const handlers = new Map<string, Handler[]>()
  const on = vi.fn((event: string, handler: Handler) => {
    handlers.set(event, [...(handlers.get(event) ?? []), handler])
  })
  return {
    user: undefined,
    signalRepository: { lidMapping: { getPNForLID: async () => "998901234567:0@s.whatsapp.net" } },
    authState: { keys: { get: () => ({}) } },
    ev: {
      on,
      removeAllListeners: vi.fn((event: string) => {
        handlers.delete(event)
      }),
    },
    ws: { on },
    end: vi.fn(),
    logout: vi.fn(),
    sendMessage: vi.fn(async () => ({ key: { id: "wa-out-1" } })),
    updateMediaMessage: vi.fn(),
    profilePictureUrl: vi.fn(),
    emit: (event: string, payload: unknown) => {
      for (const handler of handlers.get(event) ?? []) void handler(payload)
    },
  }
}

const makeWASocket = vi.fn(() => {
  const sock = createFakeSocket()
  sockets.push(sock)
  return sock
})

const channelAccountFindUnique = vi.fn()
const channelAccountUpdateMany = vi.fn()
const channelAccountUpdate = vi.fn()
const sessionFindUnique = vi.fn()
const sessionFindMany = vi.fn()
const sessionUpdateMany = vi.fn()
const sessionUpdate = vi.fn()
const conversationFindUnique = vi.fn()
const conversationUpsert = vi.fn()
const conversationUpdateMany = vi.fn()
const messageFindUnique = vi.fn()
const messageCreate = vi.fn()
const conversationFindMany = vi.fn()
const conversationUpdate = vi.fn()
const contactIdentityFindUnique = vi.fn()
const contactFindUnique = vi.fn()
const contactUpdateMany = vi.fn()
const incomingRetryAdd = vi.fn()
const downloadMediaMessage = vi.fn()
const uploadMediaBufferToR2 = vi.fn()
const uploadRemoteMediaToR2 = vi.fn()
const ensureLeadForConversation = vi.fn()
const resetConversationUnreadCount = vi.fn()
const resetConversationUnreadCountByConversationId = vi.fn()
const messageFindFirst = vi.fn()
const messageUpdateMany = vi.fn()
const markOutboundMessagesRead = vi.fn()
const broadcastToWorkspace = vi.fn()

const acquireLease = vi.fn()
const releaseLease = vi.fn()
const getPrismaAuthState = vi.fn()
const inspectWhatsAppAuthState = vi.fn()

vi.mock("@whiskeysockets/baileys", () => ({
  default: makeWASocket,
  Browsers: { ubuntu: vi.fn(() => ["Ubuntu", "Chrome", "1"]) },
  DisconnectReason: {
    connectionClosed: 428,
    connectionLost: 408,
    connectionReplaced: 440,
    timedOut: 408,
    loggedOut: 401,
    badSession: 500,
    restartRequired: 515,
    multideviceMismatch: 411,
    forbidden: 403,
    unavailableService: 503,
  },
  fetchLatestWaWebVersion: vi.fn(async () => ({ version: [2, 3000, 1] })),
  downloadMediaMessage,
  jidNormalizedUser: (jid?: string) => jid?.replace(/:\d+@/, "@") ?? "",
  proto: {
    WebMessageInfo: {
      Status: { ERROR: 0, PENDING: 1, SERVER_ACK: 2, DELIVERY_ACK: 3, READ: 4, PLAYED: 5 },
      StubType: {
        CALL_MISSED_VOICE: 1,
        CALL_MISSED_VIDEO: 2,
        CALL_MISSED_GROUP_VOICE: 3,
        CALL_MISSED_GROUP_VIDEO: 4,
      },
    },
  },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findUnique: channelAccountFindUnique,
      updateMany: channelAccountUpdateMany,
      update: channelAccountUpdate,
    },
    whatsAppSession: {
      findUnique: sessionFindUnique,
      findMany: sessionFindMany,
      updateMany: sessionUpdateMany,
      update: sessionUpdate,
    },
    conversation: {
      findUnique: conversationFindUnique,
      findMany: conversationFindMany,
      upsert: conversationUpsert,
      update: conversationUpdate,
      updateMany: conversationUpdateMany,
    },
    $transaction: (writes: Promise<unknown>[]) => Promise.all(writes),
    contact: {
      findUnique: contactFindUnique,
      updateMany: contactUpdateMany,
    },
    contactIdentity: {
      findUnique: contactIdentityFindUnique,
    },
    timelineEvent: { create: vi.fn() },
    message: {
      findUnique: messageFindUnique,
      findFirst: messageFindFirst,
      create: messageCreate,
      updateMany: messageUpdateMany,
    },
  },
}))

vi.mock("@/lib/server/whatsapp/socket-lease", () => ({
  WHATSAPP_SOCKET_LEASE_TTL_MS: 45_000,
  WHATSAPP_SOCKET_LEASE_RENEW_INTERVAL_MS: 15_000,
  acquireWhatsAppSocketLease: acquireLease,
  releaseWhatsAppSocketLease: releaseLease,
}))

vi.mock("@/lib/server/whatsapp-auth-state", () => ({
  getPrismaAuthState,
  inspectWhatsAppAuthState,
  isWhatsAppAuthStateCorruptError: () => false,
}))

vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn() }))
vi.mock("@/lib/server/events", () => ({ recordTimelineEvent: vi.fn(), emitEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastToWorkspace }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn(async () => {}) }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/queue", () => ({ createQueue: () => ({ add: incomingRetryAdd }) }))
vi.mock("@/lib/server/media-storage", () => ({ uploadMediaBufferToR2, uploadRemoteMediaToR2 }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation }))
vi.mock("@/lib/server/inbox/read-state", () => ({
  markOutboundMessagesRead,
  resetConversationUnreadCount,
  resetConversationUnreadCountByConversationId,
}))
vi.mock("@/lib/server/logger", () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

async function flushAsync(rounds = 15): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
}

function authHandle() {
  return {
    state: { creds: {}, keys: {} },
    saveCreds: vi.fn(async () => {}),
    flush: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  }
}

async function loadClient() {
  return import("@/lib/server/whatsapp-client")
}

describe("WhatsApp client lifecycle", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] })
    sockets.length = 0
    delete process.env.WHATSAPP_RECONNECT_MAX_ATTEMPTS

    channelAccountFindUnique.mockResolvedValue({ status: "connecting" })
    channelAccountUpdateMany.mockResolvedValue({ count: 1 })
    channelAccountUpdate.mockResolvedValue({})
    sessionFindUnique.mockResolvedValue({ status: "connecting", qrCode: null, lastSyncAt: null })
    sessionFindMany.mockResolvedValue([])
    sessionUpdateMany.mockResolvedValue({ count: 1 })
    sessionUpdate.mockResolvedValue({})
    conversationFindUnique.mockResolvedValue(null)
    conversationFindMany.mockResolvedValue([])
    conversationUpsert.mockResolvedValue({ id: "conv-1" })
    messageFindUnique.mockResolvedValue(null)
    messageFindFirst.mockResolvedValue(null)
    messageCreate.mockImplementation(async ({ data }) => ({ id: "msg-1", ...data }))
    contactIdentityFindUnique.mockResolvedValue({ contactId: "c-1", contact: { id: "c-1", avatarUrl: "x" } })
    contactFindUnique.mockResolvedValue({ avatarUrl: "https://cdn.example.uz/a.jpg", deletedAt: null })
    acquireLease.mockResolvedValue("acquired")
    releaseLease.mockResolvedValue(undefined)
    getPrismaAuthState.mockImplementation(async () => authHandle())
    inspectWhatsAppAuthState.mockReturnValue("registered")
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("starts only one socket for concurrent starts of the same account", async () => {
    const { createWhatsAppClient } = await loadClient()

    const [first, second] = await Promise.all([
      createWhatsAppClient("acc-1", "ws-1"),
      createWhatsAppClient("acc-1", "ws-1"),
    ])

    expect(makeWASocket).toHaveBeenCalledTimes(1)
    expect(first).toBe(second)
    expect(first).toBe(sockets[0])
  })

  it("does not start a socket when the lease is held by another instance", async () => {
    acquireLease.mockResolvedValue("held_by_other")
    const { createWhatsAppClient } = await loadClient()

    await expect(createWhatsAppClient("acc-1", "ws-1")).resolves.toBeNull()
    expect(makeWASocket).not.toHaveBeenCalled()
  })

  it("starts without a lease when redis is unavailable (fail-open)", async () => {
    acquireLease.mockResolvedValue("unavailable")
    const { createWhatsAppClient } = await loadClient()

    const client = await createWhatsAppClient("acc-1", "ws-1")
    expect(client).toBe(sockets[0])
    expect(makeWASocket).toHaveBeenCalledTimes(1)
  })

  it("never starts a socket for a user-disconnected account", async () => {
    channelAccountFindUnique.mockResolvedValue({ status: "disconnected" })
    const { createWhatsAppClient } = await loadClient()

    await expect(createWhatsAppClient("acc-1", "ws-1")).resolves.toBeNull()
    expect(makeWASocket).not.toHaveBeenCalled()
    expect(acquireLease).not.toHaveBeenCalled()
  })

  it("cancels a pending reconnect on intentional disconnect", async () => {
    const { createWhatsAppClient, disconnectClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    sockets[0]!.emit("connection.update", { connection: "close", lastDisconnect: { error: undefined } })
    await flushAsync()
    expect(channelAccountUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "reconnecting" } })
    )

    await disconnectClient("acc-1")
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    await flushAsync()

    expect(makeWASocket).toHaveBeenCalledTimes(1)
    expect(sockets[0]!.logout).not.toHaveBeenCalled()
    expect(releaseLease).toHaveBeenCalledWith("acc-1")
  })

  it("keeps retrying after the attempt cap and alerts monitoring once", async () => {
    process.env.WHATSAPP_RECONNECT_MAX_ATTEMPTS = "2"
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    for (let attempt = 0; attempt < 4; attempt += 1) {
      sockets[sockets.length - 1]!.emit("connection.update", {
        connection: "close",
        lastDisconnect: { error: undefined },
      })
      await flushAsync()
      await vi.advanceTimersByTimeAsync(2 * 60_000)
      await flushAsync()
    }
    expect(makeWASocket).toHaveBeenCalledTimes(5)

    const { notifyIntegrationActivity } = await import("@/lib/server/monitoring/activity-alerts")
    const exhaustedAlerts = vi
      .mocked(notifyIntegrationActivity)
      .mock.calls.filter(([alert]) => alert.reason === "whatsapp_reconnect_exhausted")
    expect(exhaustedAlerts).toHaveLength(1)
    expect(channelAccountUpdateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "error" } })
    )
    expect(releaseLease).not.toHaveBeenCalled()
  })

  it("restores interrupted sessions with registered creds only", async () => {
    sessionFindMany.mockResolvedValue([
      { channelAccountId: "acc-1", workspaceId: "ws-1", status: "connecting", authState: "registered" },
      { channelAccountId: "acc-2", workspaceId: "ws-1", status: "qr_ready", authState: "fresh" },
    ])
    inspectWhatsAppAuthState.mockImplementation((raw: string) => (raw === "registered" ? "registered" : "unregistered"))
    const { initializeAllWhatsAppClients } = await loadClient()

    await initializeAllWhatsAppClients()

    expect(sessionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ["connected", "reconnecting", "connecting", "qr_ready", "error"] },
          channelAccount: { is: { status: { not: "disconnected" } } },
        },
      })
    )
    expect(makeWASocket).toHaveBeenCalledTimes(1)
    // Oldingi jarayonning QR kodi endi ishlamaydi
    expect(sessionUpdate).toHaveBeenCalledWith({
      where: { channelAccountId: "acc-2" },
      data: { status: "disconnected", qrCode: null },
    })
    expect(channelAccountUpdate).toHaveBeenCalledWith({ where: { id: "acc-2" }, data: { status: "disconnected" } })
  })

  it("ignores own/old append upserts and does not reprocess stored ones", async () => {
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    const nowSec = Math.floor(Date.now() / 1000)
    const statusReadsAfterStart = channelAccountFindUnique.mock.calls.length

    sockets[0]!.emit("messages.upsert", {
      type: "append",
      messages: [
        { key: { remoteJid: "998901234567@s.whatsapp.net", id: "own", fromMe: true }, message: { conversation: "a" }, messageTimestamp: nowSec },
        { key: { remoteJid: "998901234567@s.whatsapp.net", id: "old", fromMe: false }, message: { conversation: "b" }, messageTimestamp: nowSec - 3 * 24 * 3600 },
      ],
    })
    await flushAsync()
    expect(channelAccountFindUnique.mock.calls.length).toBe(statusReadsAfterStart)
    expect(conversationFindUnique).not.toHaveBeenCalled()

    conversationFindUnique.mockResolvedValue({ id: "conv-1" })
    messageFindUnique.mockResolvedValue({ id: "msg-1" })
    sockets[0]!.emit("messages.upsert", {
      type: "append",
      messages: [
        { key: { remoteJid: "998901234567@s.whatsapp.net", id: "offline-1", fromMe: false }, message: { conversation: "c" }, messageTimestamp: nowSec },
      ],
    })
    await flushAsync()

    expect(conversationFindUnique).toHaveBeenCalledTimes(1)
    expect(conversationUpsert).not.toHaveBeenCalled()
    expect(messageCreate).not.toHaveBeenCalled()
  })

  it.each([
    ["from the phone", "notify", 0],
    ["from the phone while the CRM was offline", "append", 600],
  ])("saves a reply written %s and stops the response deadline", async (_name, type, secondsAgo) => {
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    const answeredAtSec = Math.floor(Date.now() / 1000) - secondsAgo

    sockets[0]!.emit("messages.upsert", {
      type,
      messages: [
        { key: { remoteJid: "998901234567@s.whatsapp.net", id: "phone-1", fromMe: true }, message: { conversation: "Ha, bor" }, messageTimestamp: answeredAtSec },
      ],
    })
    await flushAsync()

    expect(messageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          conversationId: "conv-1",
          direction: "out",
          externalMessageId: "phone-1",
          text: "Ha, bor",
          createdAt: new Date(answeredAtSec * 1000),
        }),
      })
    )
    expect(conversationUpdateMany).toHaveBeenCalledWith({
      where: {
        workspaceId: "ws-1",
        id: "conv-1",
        slaBreachAt: { lte: new Date(answeredAtSec * 1000 + 3_600_000) },
      },
      data: { slaStatus: "ok", slaBreachAt: null },
    })
    expect(conversationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { archivedAt: null, deletedAt: null } })
    )
    expect(resetConversationUnreadCountByConversationId).toHaveBeenCalledTimes(1)
    expect(ensureLeadForConversation).not.toHaveBeenCalled()
  })

  it("keeps the unread badge when the customer wrote after a reply that arrives late", async () => {
    messageFindFirst.mockResolvedValue({ id: "newer-in" })
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    sockets[0]!.emit("messages.upsert", {
      type: "append",
      messages: [
        { key: { remoteJid: "998901234567@s.whatsapp.net", id: "phone-1", fromMe: true }, message: { conversation: "Ha, bor" }, messageTimestamp: Math.floor(Date.now() / 1000) - 600 },
      ],
    })
    await flushAsync()

    expect(messageCreate).toHaveBeenCalledTimes(1)
    expect(resetConversationUnreadCountByConversationId).not.toHaveBeenCalled()
  })

  it.each([
    ["given by WhatsApp", "998901234567@s.whatsapp.net"],
    ["known to Baileys only", undefined],
  ])("keeps one chat when the customer moves to a LID address, phone %s", async (_name, remoteJidAlt) => {
    conversationFindMany.mockResolvedValue([{ externalChatId: "998901234567@s.whatsapp.net" }])
    contactIdentityFindUnique.mockResolvedValue({ contactId: "c-1", contact: { id: "c-1", avatarUrl: "x" } })
    conversationUpsert.mockResolvedValue({ id: "conv-1" })
    messageCreate.mockResolvedValue({ id: "msg-1", text: "Salom" })
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    sockets[0]!.emit("messages.upsert", {
      type: "notify",
      messages: [
        { key: { remoteJid: "78023030218781@lid", remoteJidAlt, id: "m-1", fromMe: false }, message: { conversation: "Salom" }, messageTimestamp: Math.floor(Date.now() / 1000) },
      ],
    })
    await flushAsync()

    expect(conversationUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          workspaceId_channelAccountId_externalChatId: {
            workspaceId: "ws-1",
            channelAccountId: "acc-1",
            externalChatId: "998901234567@s.whatsapp.net",
          },
        },
      })
    )
    expect(messageCreate).toHaveBeenCalledTimes(1)
  })

  it("does not take the own number of a phone reply for the customer's address", async () => {
    conversationFindMany.mockResolvedValue([{ externalChatId: "998901234567@s.whatsapp.net" }])
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    sockets[0]!.user = { id: "998900000000:5@s.whatsapp.net" }

    sockets[0]!.emit("messages.upsert", {
      type: "notify",
      messages: [
        { key: { remoteJid: "78023030218781@lid", remoteJidAlt: "998900000000@s.whatsapp.net", id: "phone-1", fromMe: true }, message: { conversation: "Ha, bor" }, messageTimestamp: Math.floor(Date.now() / 1000) },
      ],
    })
    await flushAsync()

    expect(conversationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          workspaceId: "ws-1",
          channelAccountId: "acc-1",
          externalChatId: { in: ["78023030218781@lid", "998901234567@s.whatsapp.net"] },
        },
      })
    )
    expect(conversationUpsert.mock.calls[0]![0].create.externalChatId).toBe("998901234567@s.whatsapp.net")
  })

  it("finds a chat stored under the LID address when only the phone address arrives", async () => {
    conversationFindMany.mockResolvedValue([{ externalChatId: "78023030218781@lid" }])
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    sockets[0]!.authState.keys.get = (type, ids) =>
      type === "lid-mapping" && ids[0] === "998901234567" ? { "998901234567": "78023030218781" } : {}

    sockets[0]!.emit("messages.upsert", {
      type: "notify",
      messages: [
        { key: { remoteJid: "998901234567@s.whatsapp.net", id: "phone-1", fromMe: true }, message: { conversation: "Ha, bor" }, messageTimestamp: Math.floor(Date.now() / 1000) },
      ],
    })
    await flushAsync()

    expect(conversationUpsert.mock.calls[0]![0].create.externalChatId).toBe("78023030218781@lid")
  })

  const customerMessage = (message: Record<string, unknown>, id = "m-1") => ({
    type: "notify",
    messages: [
      {
        key: { remoteJid: "998901234567@s.whatsapp.net", id, fromMe: false },
        pushName: "Ali",
        message,
        messageTimestamp: Math.floor(Date.now() / 1000),
      },
    ],
  })

  it("queues a message the database did not take and saves it from the queue later", async () => {
    conversationUpsert.mockRejectedValueOnce(new Error("db down"))
    const { createWhatsAppClient, saveWhatsAppWebMessage } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    sockets[0]!.emit("messages.upsert", customerMessage({ conversation: "Salom" }))
    await flushAsync()

    expect(messageCreate).not.toHaveBeenCalled()
    expect(incomingRetryAdd).toHaveBeenCalledTimes(1)
    const [, queued, options] = incomingRetryAdd.mock.calls[0]!
    expect(options).toEqual({ delay: 5_000, maxAttempts: 10 })

    await saveWhatsAppWebMessage(JSON.parse(JSON.stringify(queued)))
    expect(messageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ direction: "in", externalMessageId: "m-1", text: "Salom", createdAt: expect.any(Date) }),
      })
    )
    expect(conversationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ unreadCount: { increment: 1 } }) })
    )
  })

  it("only moves the chat time forward and never through the upsert", async () => {
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    const messageAt = new Date(Math.floor(Date.now() / 1000) * 1000)

    sockets[0]!.emit("messages.upsert", customerMessage({ conversation: "Salom" }))
    await flushAsync()

    expect(conversationUpsert.mock.calls[0]![0].update).toEqual({ contactId: "c-1" })
    expect(conversationUpdateMany).toHaveBeenCalledWith({
      where: { id: "conv-1", workspaceId: "ws-1", OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: messageAt } }] },
      data: { lastMessageAt: messageAt },
    })
  })

  it("brings a contact back from the trash when the customer writes again", async () => {
    contactFindUnique.mockResolvedValue({ phone: null, email: null, deletedAt: new Date(), avatarUrl: "https://cdn.example.uz/a.jpg" })
    contactUpdateMany.mockResolvedValue({ count: 1 })
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    sockets[0]!.emit("messages.upsert", customerMessage({ conversation: "Salom" }))
    await flushAsync()

    expect(contactUpdateMany).toHaveBeenCalledWith({
      where: { id: "c-1", workspaceId: "ws-1", deletedAt: { not: null } },
      data: { deletedAt: null },
    })
    expect(messageCreate).toHaveBeenCalledTimes(1)
  })

  it("saves the message before it asks WhatsApp for the contact photo", async () => {
    contactFindUnique.mockResolvedValue({ avatarUrl: "https://pps.whatsapp.net/v/old.jpg", deletedAt: null })
    uploadRemoteMediaToR2.mockResolvedValue({ url: "https://cdn.example.uz/new.jpg" })
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    sockets[0]!.profilePictureUrl.mockResolvedValue("https://pps.whatsapp.net/v/new.jpg")

    sockets[0]!.emit("messages.upsert", customerMessage({ conversation: "Salom" }))
    await flushAsync()
    sockets[0]!.emit("messages.upsert", customerMessage({ conversation: "Yana salom" }, "m-2"))
    await flushAsync()

    expect(sockets[0]!.profilePictureUrl).toHaveBeenCalledTimes(1)
    expect(messageCreate.mock.invocationCallOrder[0]!).toBeLessThan(
      sockets[0]!.profilePictureUrl.mock.invocationCallOrder[0]!
    )
    expect(contactUpdateMany).toHaveBeenCalledWith({
      where: { id: "c-1", workspaceId: "ws-1", avatarUrl: "https://pps.whatsapp.net/v/old.jpg" },
      data: { avatarUrl: "https://cdn.example.uz/new.jpg" },
    })
  })

  it.each([
    ["a network error", new Error("fetch failed"), 0],
    ["a file WhatsApp already dropped", { output: { statusCode: 410 } }, 1],
  ])("downloads the file again after %s", async (_name, error, reuploads) => {
    downloadMediaMessage.mockRejectedValueOnce(error).mockResolvedValueOnce(Buffer.from("jpg"))
    uploadMediaBufferToR2.mockResolvedValue({ url: "https://cdn.example.uz/p.jpg", mediaType: "image/jpeg" })
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    sockets[0]!.emit("messages.upsert", customerMessage({ imageMessage: { mimetype: "image/jpeg", caption: "Pasport" } }))
    await flushAsync()
    await vi.advanceTimersByTimeAsync(1_000)
    await flushAsync()

    expect(sockets[0]!.updateMediaMessage).toHaveBeenCalledTimes(reuploads)
    expect(messageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ text: "Pasport", mediaUrl: "https://cdn.example.uz/p.jpg", mediaType: "image/jpeg" }),
      })
    )
  })

  it.each([
    ["the customer hung up", "terminate", undefined, "missed"],
    ["the operator declined it on the phone", "terminate", "rejected_elsewhere", "declined"],
    ["the operator answered it on the phone", "terminate", "accepted_elsewhere", null],
    ["it rang out, which Baileys reports as a message itself", "timeout", "timeout", null],
  ])("handles a call when %s", async (_name, status, reason, callType) => {
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    const call = { id: "call-1", chatId: "998901234567@s.whatsapp.net", from: "998901234567@s.whatsapp.net", date: new Date(), offline: false, isVideo: false, isGroup: false }

    for (const progress of ["offer", "ringing", "preaccept", "transport", "relaylatency"]) {
      sockets[0]!.emit("call", [{ ...call, status: progress }])
    }
    sockets[0]!.emit("CB:call", {
      tag: "call",
      attrs: {},
      content: [{ tag: "terminate", attrs: { "call-id": "call-1", ...(reason ? { reason } : {}) } }],
    })
    sockets[0]!.emit("call", [{ ...call, status }])
    await flushAsync()

    expect(messageCreate.mock.calls.map(([input]) => [input.data.externalMessageId, input.data.callType])).toEqual(
      callType ? [["call-1", callType]] : []
    )
  })

  it("does not clear the unread badge when the chat is marked unread on the phone", async () => {
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    sockets[0]!.emit("chats.update", [{ id: "998901234567@s.whatsapp.net", unreadCount: -1 }])
    await flushAsync()
    expect(resetConversationUnreadCount).not.toHaveBeenCalled()

    sockets[0]!.emit("chats.update", [{ id: "998901234567@s.whatsapp.net", unreadCount: 0 }])
    await flushAsync()
    expect(resetConversationUnreadCount).toHaveBeenCalled()
  })

  it("stays offline for WhatsApp and records the sync time only after missed messages arrived", async () => {
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    expect(makeWASocket).toHaveBeenCalledWith(expect.objectContaining({ markOnlineOnConnect: false }))
    const syncWrites = () => sessionUpdateMany.mock.calls.filter(([input]) => "lastSyncAt" in input.data)

    sockets[0]!.user = { id: "998900000000:5@s.whatsapp.net" }
    sockets[0]!.emit("connection.update", { connection: "open" })
    await flushAsync()
    expect(syncWrites()).toHaveLength(0)

    sockets[0]!.emit("connection.update", { receivedPendingNotifications: true })
    await flushAsync()
    expect(syncWrites()).toHaveLength(1)
  })

  it("sends the text of an audio message after the audio", async () => {
    const { createWhatsAppClient, sendWhatsAppMessage } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    sockets[0]!.user = { id: "998900000000:5@s.whatsapp.net" }
    sockets[0]!.emit("connection.update", { connection: "open" })
    await flushAsync()

    const audio = { url: "https://cdn.example.uz/a.ogg", mediaType: "audio/ogg" }
    const result = await sendWhatsAppMessage("acc-1", "998901234567@s.whatsapp.net", "Tinglab ko'ring", audio)

    expect(result).toEqual({ key: { id: "wa-out-1" } })
    expect(sockets[0]!.sendMessage.mock.calls.map(([, content]) => content)).toEqual([
      { audio: { url: audio.url }, mimetype: "audio/ogg" },
      { text: "Tinglab ko'ring" },
    ])
  })

  it("logs the linked device out on request and still closes the socket when WhatsApp does not answer", async () => {
    const { createWhatsAppClient, disconnectClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    sockets[0]!.logout.mockReturnValue(new Promise(() => {}))

    const disconnected = disconnectClient("acc-1", { logout: true })
    await flushAsync()
    await vi.advanceTimersByTimeAsync(5_000)
    await disconnected

    expect(sockets[0]!.logout).toHaveBeenCalledTimes(1)
    expect(sockets[0]!.end).toHaveBeenCalled()
    expect(releaseLease).toHaveBeenCalledWith("acc-1")
  })

  it("leaves a connection that starts while the old device is logging out alone", async () => {
    const oldAuth = authHandle()
    const newAuth = authHandle()
    getPrismaAuthState.mockResolvedValueOnce(oldAuth).mockResolvedValueOnce(newAuth)
    const { createWhatsAppClient, disconnectClient, shutdownAllWhatsAppClients } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")
    sockets[0]!.logout.mockReturnValue(new Promise(() => {}))

    const disconnected = disconnectClient("acc-1", { logout: true })
    await createWhatsAppClient("acc-1", "ws-1")
    await vi.advanceTimersByTimeAsync(5_000)
    await disconnected

    expect(sockets).toHaveLength(2)
    expect(oldAuth.close).toHaveBeenCalledTimes(1)
    expect(newAuth.close).not.toHaveBeenCalled()
    expect(sockets[1]!.end).not.toHaveBeenCalled()
    expect(releaseLease).not.toHaveBeenCalled()

    await shutdownAllWhatsAppClients()
    expect(newAuth.flush).toHaveBeenCalledTimes(1)
  })

  it("marks own messages read from one-to-one receipts under either address", async () => {
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    sockets[0]!.emit("messages.update", [
      { key: { remoteJid: "78023030218781:3@lid", id: "read-1", fromMe: true }, update: { status: 4 } },
      { key: { remoteJid: "998901234567@s.whatsapp.net", id: "delivered-1", fromMe: true }, update: { status: 3 } },
      { key: { remoteJid: "998901234567@s.whatsapp.net", id: "theirs-1", fromMe: false }, update: { status: 4 } },
    ])
    await flushAsync()

    expect(markOutboundMessagesRead.mock.calls.map(([input]) => [input.externalChatIds, input.externalMessageIds])).toEqual([
      [["78023030218781@lid"], ["read-1"]],
      [["998901234567@s.whatsapp.net"], ["read-1"]],
    ])
  })

  it("marks a message failed when WhatsApp rejects it, even before its id was stored", async () => {
    messageFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "msg-1", conversationId: "conv-1" })
    messageUpdateMany.mockResolvedValue({ count: 1 })
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    sockets[0]!.emit("messages.update", [
      { key: { remoteJid: "998901234567@s.whatsapp.net", id: "wa-1", fromMe: true }, update: { status: 0 } },
    ])
    await flushAsync()
    expect(messageUpdateMany).not.toHaveBeenCalled()
    vi.advanceTimersByTime(5_000)
    await flushAsync()

    expect(messageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", status: { in: ["pending", "sent"] } },
      data: { status: "failed" },
    })
    expect(broadcastToWorkspace).toHaveBeenCalledWith("ws-1", {
      type: "message.sent",
      payload: { conversationId: "conv-1", messageId: "msg-1", status: "failed" },
    })
  })

  it("drops inbound and closes the socket when the account was disconnected", async () => {
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    channelAccountFindUnique.mockResolvedValue({ status: "disconnected" })
    vi.advanceTimersByTime(11_000) // status cache TTL (10s) dan o'tadi

    sockets[0]!.emit("messages.upsert", {
      type: "notify",
      messages: [
        { key: { remoteJid: "998901234567@s.whatsapp.net", id: "m-1", fromMe: false }, message: { conversation: "Salom" }, messageTimestamp: Math.floor(Date.now() / 1000) },
      ],
    })
    await flushAsync()

    expect(sockets[0]!.end).toHaveBeenCalled()
    expect(conversationUpsert).not.toHaveBeenCalled()
    expect(messageCreate).not.toHaveBeenCalled()
  })

  it("shutdown ends sockets without logout and blocks new starts", async () => {
    const { createWhatsAppClient, shutdownAllWhatsAppClients } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    await shutdownAllWhatsAppClients()

    expect(sockets[0]!.end).toHaveBeenCalled()
    expect(sockets[0]!.logout).not.toHaveBeenCalled()
    expect(releaseLease).toHaveBeenCalledWith("acc-1")
    expect(channelAccountUpdateMany).not.toHaveBeenCalled()
    await expect(createWhatsAppClient("acc-2", "ws-1")).resolves.toBeNull()
  })
})
