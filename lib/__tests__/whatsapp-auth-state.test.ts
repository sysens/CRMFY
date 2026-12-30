import { beforeEach, describe, expect, it, vi } from "vitest"
import { BufferJSON, initAuthCreds } from "@whiskeysockets/baileys"

const { sessionFindUnique, sessionUpdate, channelAccountUpdateMany } = vi.hoisted(() => ({
  sessionFindUnique: vi.fn(),
  sessionUpdate: vi.fn(),
  channelAccountUpdateMany: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    whatsAppSession: {
      findUnique: sessionFindUnique,
      update: sessionUpdate,
    },
    channelAccount: {
      updateMany: channelAccountUpdateMany,
    },
  },
}))

// Deterministik "shifrlash": `enc:` prefiks. decryptSecret mos kelmasa kirishni qaytaradi (real xulq).
vi.mock("@/lib/server/crypto", () => ({
  encryptSecret: (value: string) => `enc:${value}`,
  decryptSecret: (value: string) => (value.startsWith("enc:") ? value.slice(4) : value),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

import {
  WhatsAppAuthStateCorruptError,
  getPrismaAuthState,
  inspectWhatsAppAuthState,
} from "@/lib/server/whatsapp-auth-state"

function storedState(value: unknown): string {
  return `enc:${JSON.stringify(value, BufferJSON.replacer)}`
}

function authStateWrites(): string[] {
  return sessionUpdate.mock.calls
    .map(([args]) => (args as { data: { authState?: string } }).data.authState)
    .filter((value): value is string => typeof value === "string")
}

describe("WhatsApp Prisma auth state", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionUpdate.mockResolvedValue({})
    channelAccountUpdateMany.mockResolvedValue({ count: 1 })
  })

  it("treats an encrypted empty object as a fresh pairing", async () => {
    sessionFindUnique.mockResolvedValue({ authState: "enc:{}" })

    const handle = await getPrismaAuthState("acc-1")

    expect(handle.state.creds.noiseKey).toBeDefined()
    expect(sessionUpdate).not.toHaveBeenCalled()
    expect(channelAccountUpdateMany).not.toHaveBeenCalled()
  })

  it("fails loudly on an unreadable blob without overwriting it", async () => {
    sessionFindUnique.mockResolvedValue({ authState: "v1:not:decryptable:blob" })

    await expect(getPrismaAuthState("acc-1")).rejects.toBeInstanceOf(WhatsAppAuthStateCorruptError)

    expect(authStateWrites()).toHaveLength(0)
    expect(sessionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { channelAccountId: "acc-1" },
        data: expect.objectContaining({ status: "error" }),
      })
    )
    expect(channelAccountUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "acc-1", status: { not: "disconnected" } },
        data: { status: "error" },
      })
    )
  })

  it("serializes and coalesces key writes, persisting the latest state last", async () => {
    sessionFindUnique.mockResolvedValue({ authState: storedState({ creds: initAuthCreds(), keys: {} }) })

    let inFlight = 0
    let maxInFlight = 0
    const releases: Array<() => void> = []
    sessionUpdate.mockImplementation(async () => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise<void>((resolve) => releases.push(resolve))
      inFlight -= 1
      return {}
    })

    const handle = await getPrismaAuthState("acc-1")
    const first = handle.state.keys.set({ "pre-key": { "1": { public: Buffer.from("a"), private: Buffer.from("b") } } })
    const second = handle.state.keys.set({ "pre-key": { "2": { public: Buffer.from("c"), private: Buffer.from("d") } } })
    const third = handle.state.keys.set({ "pre-key": { "1": null } })

    // Bitta yozuv ishlayapti, qolgan ikkitasi bitta navbatdagi yozuvga birlashgan.
    expect(sessionUpdate).toHaveBeenCalledTimes(1)
    while (releases.length > 0 || inFlight > 0) {
      releases.shift()?.()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await Promise.all([first, second, third])

    expect(maxInFlight).toBe(1)
    const writes = authStateWrites()
    expect(writes).toHaveLength(2)
    const last = JSON.parse(writes[writes.length - 1]!.slice(4), BufferJSON.reviver) as {
      keys: Record<string, Record<string, unknown>>
    }
    expect(Object.keys(last.keys["pre-key"] ?? {})).toEqual(["2"])
  })

  it("does not store per-message secrets", async () => {
    sessionFindUnique.mockResolvedValue({ authState: storedState({ creds: initAuthCreds(), keys: {} }) })
    const handle = await getPrismaAuthState("acc-1")
    const secrets = { "message-secret": { "chat_sender_1": { secret: Buffer.alloc(32) } } }

    await handle.state.keys.set(secrets)
    expect(authStateWrites()).toHaveLength(0)

    await handle.state.keys.set({ ...secrets, "lid-mapping": { "998901234567": "123" } })
    const saved = JSON.parse(authStateWrites()[0]!.slice(4), BufferJSON.reviver) as { keys: Record<string, unknown> }
    expect(saved.keys).toEqual({ "lid-mapping": { "998901234567": "123" } })
  })

  it("stops accepting writes after close()", async () => {
    sessionFindUnique.mockResolvedValue({ authState: "enc:{}" })
    const handle = await getPrismaAuthState("acc-1")

    await handle.close()
    await handle.saveCreds()

    expect(authStateWrites()).toHaveLength(0)
  })

  it("classifies stored auth states for boot restore", () => {
    const unregistered = initAuthCreds()
    const registered = { ...initAuthCreds(), me: { id: "998901234567:1@s.whatsapp.net", name: "Ali" } }

    expect(inspectWhatsAppAuthState("")).toBe("empty")
    expect(inspectWhatsAppAuthState("enc:{}")).toBe("empty")
    expect(inspectWhatsAppAuthState(storedState({ creds: unregistered, keys: {} }))).toBe("unregistered")
    expect(inspectWhatsAppAuthState(storedState({ creds: registered, keys: {} }))).toBe("registered")
    expect(inspectWhatsAppAuthState("v1:garbage:blob:x")).toBe("corrupt")
  })
})
