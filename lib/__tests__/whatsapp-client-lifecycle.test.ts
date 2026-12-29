import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Handler = (payload: unknown) => unknown

type FakeSocket = {
  user: { id: string; name?: string } | undefined
  ev: {
    on: ReturnType<typeof vi.fn>
    removeAllListeners: ReturnType<typeof vi.fn>
  }
  end: ReturnType<typeof vi.fn>
  logout: ReturnType<typeof vi.fn>
  emit: (event: string, payload: unknown) => void
}

const sockets: FakeSocket[] = []

function createFakeSocket(): FakeSocket {
  const handlers = new Map<string, Handler[]>()
  return {
    user: undefined,
    ev: {
      on: vi.fn((event: string, handler: Handler) => {
        handlers.set(event, [...(handlers.get(event) ?? []), handler])
      }),
      removeAllListeners: vi.fn((event: string) => {
        handlers.delete(event)
      }),
    },
    end: vi.fn(),
    logout: vi.fn(),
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
const messageFindUnique = vi.fn()
const messageCreate = vi.fn()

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
  downloadMediaMessage: vi.fn(),
  proto: {
    WebMessageInfo: {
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
      upsert: conversationUpsert,
    },
    message: {
      findUnique: messageFindUnique,
      create: messageCreate,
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
vi.mock("@/lib/server/realtime", () => ({ broadcastToWorkspace: vi.fn() }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn(async () => {}) }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/media-storage", () => ({ uploadMediaBufferToR2: vi.fn() }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: vi.fn() }))
vi.mock("@/lib/server/inbox/read-state", () => ({
  markOutboundMessagesRead: vi.fn(),
  resetConversationUnreadCount: vi.fn(),
  resetConversationUnreadCountByConversationId: vi.fn(),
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
    messageFindUnique.mockResolvedValue(null)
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

  it("stops reconnecting after the configured attempt cap", async () => {
    process.env.WHATSAPP_RECONNECT_MAX_ATTEMPTS = "2"
    const { createWhatsAppClient } = await loadClient()
    await createWhatsAppClient("acc-1", "ws-1")

    for (let attempt = 0; attempt < 2; attempt += 1) {
      sockets[sockets.length - 1]!.emit("connection.update", {
        connection: "close",
        lastDisconnect: { error: undefined },
      })
      await flushAsync()
      await vi.advanceTimersByTimeAsync(2 * 60_000)
      await flushAsync()
    }
    expect(makeWASocket).toHaveBeenCalledTimes(3)

    sockets[sockets.length - 1]!.emit("connection.update", { connection: "close", lastDisconnect: { error: undefined } })
    await flushAsync()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    await flushAsync()

    expect(makeWASocket).toHaveBeenCalledTimes(3)
    expect(channelAccountUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "error" } }))
    expect(releaseLease).toHaveBeenCalledWith("acc-1")
  })

  it("restores connected and reconnecting sessions with registered creds only", async () => {
    sessionFindMany.mockResolvedValue([
      { channelAccountId: "acc-1", workspaceId: "ws-1", status: "reconnecting", authState: "registered" },
      { channelAccountId: "acc-2", workspaceId: "ws-1", status: "connected", authState: "fresh" },
    ])
    inspectWhatsAppAuthState.mockImplementation((raw: string) => (raw === "registered" ? "registered" : "unregistered"))
    const { initializeAllWhatsAppClients } = await loadClient()

    await initializeAllWhatsAppClients()

    expect(sessionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ["connected", "reconnecting"] },
          channelAccount: { is: { status: { not: "disconnected" } } },
        },
      })
    )
    expect(makeWASocket).toHaveBeenCalledTimes(1)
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
