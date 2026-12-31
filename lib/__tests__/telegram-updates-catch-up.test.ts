import bigInt from "big-integer"
import { Api, type TelegramClient } from "telegram"
import type { Redis } from "ioredis"
import { beforeEach, describe, expect, it, vi } from "vitest"

const dispatchUpdate = vi.fn()

vi.mock("telegram/client/updates", () => ({
  _dispatchUpdate: (...args: unknown[]) => dispatchUpdate(...args),
}))

const STATE_KEY = `${process.env.TELEGRAM_REDIS_PREFIX ?? ""}telegram:updates-state:acc-1`

function serverState(pts: number, date = 1_000) {
  return new Api.updates.State({ pts, qts: 0, date, seq: 1, unreadCount: 0 })
}

function createFakeClient() {
  return {
    connected: true,
    invoke: vi.fn(),
    addEventHandler: vi.fn(),
  }
}

function createFakePublisher(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    setex: vi.fn(async (key: string, _ttl: number, value: string) => {
      store.set(key, value)
      return "OK"
    }),
  }
}

function storedPts(publisher: ReturnType<typeof createFakePublisher>): number | undefined {
  const raw = publisher.store.get(STATE_KEY)
  return raw ? (JSON.parse(raw) as { pts: number }).pts : undefined
}

function differenceWithMessage(messageId: number, nextPts: number) {
  return new Api.updates.Difference({
    newMessages: [
      new Api.Message({
        id: messageId,
        peerId: new Api.PeerUser({ userId: bigInt(42) }),
        date: 1_001,
        message: "salom",
      }),
    ],
    newEncryptedMessages: [],
    otherUpdates: [],
    chats: [],
    users: [],
    state: serverState(nextPts, 1_001),
  })
}

async function attach(client: ReturnType<typeof createFakeClient>, publisher: ReturnType<typeof createFakePublisher>) {
  const { attachTelegramUpdatesCatchUp } = await import("../../telegram-service/utils/updates-catch-up")
  return attachTelegramUpdatesCatchUp({
    client: client as unknown as TelegramClient,
    channelAccountId: "acc-1",
    publisher: publisher as unknown as Redis,
    isActive: () => true,
  })
}

describe("telegram-service updates catch-up", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("captures and persists a baseline when no state is stored", async () => {
    const client = createFakeClient()
    const publisher = createFakePublisher()
    client.invoke.mockResolvedValue(serverState(100))
    const catchUp = await attach(client, publisher)

    await catchUp.run("startup")

    expect(client.invoke.mock.calls[0]?.[0]).toBeInstanceOf(Api.updates.GetState)
    expect(storedPts(publisher)).toBe(100)
    expect(dispatchUpdate).not.toHaveBeenCalled()
  })

  it("replays missed messages from the persisted state through the client's handlers", async () => {
    const client = createFakeClient()
    const publisher = createFakePublisher({
      [STATE_KEY]: JSON.stringify({ pts: 100, qts: 0, date: 1_000, savedAt: Date.now() }),
    })
    client.invoke.mockResolvedValue(differenceWithMessage(7, 101))
    const catchUp = await attach(client, publisher)

    await catchUp.run("startup")

    const request = client.invoke.mock.calls[0]?.[0] as Api.updates.GetDifference
    expect(request).toBeInstanceOf(Api.updates.GetDifference)
    expect(request.pts).toBe(100)
    expect(dispatchUpdate).toHaveBeenCalledTimes(1)
    const dispatched = dispatchUpdate.mock.calls[0]?.[1] as { update: Api.UpdateNewMessage }
    expect(dispatched.update).toBeInstanceOf(Api.UpdateNewMessage)
    expect((dispatched.update.message as Api.Message).id).toBe(7)
    expect(storedPts(publisher)).toBe(101)
  })

  it("replays edits made while the service was offline", async () => {
    const client = createFakeClient()
    const publisher = createFakePublisher({
      [STATE_KEY]: JSON.stringify({ pts: 100, qts: 0, date: 1_000, savedAt: Date.now() }),
    })
    const difference = differenceWithMessage(7, 102)
    const message = new Api.Message({
      id: 5,
      peerId: new Api.PeerUser({ userId: bigInt(42) }),
      date: 1_000,
      message: "qancha",
    })
    const sentAndEdited = new Api.Message({ ...message, id: 6, editDate: 1_001 })
    difference.newMessages.push(sentAndEdited)
    difference.otherUpdates = [
      new Api.UpdateReadHistoryInbox({ peer: message.peerId, maxId: 7, stillUnreadCount: 0, pts: 101, ptsCount: 0 }),
      new Api.UpdateContactsReset(),
      new Api.UpdateReadHistoryOutbox({ peer: message.peerId, maxId: 5, pts: 101, ptsCount: 0 }),
      new Api.UpdateEditMessage({ message, pts: 102, ptsCount: 1 }),
    ]
    client.invoke.mockResolvedValue(difference)
    const catchUp = await attach(client, publisher)

    await catchUp.run("startup")

    const updates = dispatchUpdate.mock.calls.map(
      (call) => (call[1] as { update: Api.UpdateEditMessage | Api.UpdateReadHistoryInbox }).update
    )
    expect(updates.map((update) => [update.className, "maxId" in update ? update.maxId : update.message.id])).toEqual([
      ["UpdateNewMessage", 7],
      ["UpdateNewMessage", 6],
      ["UpdateEditMessage", 6],
      ["UpdateReadHistoryInbox", 7],
      ["UpdateReadHistoryOutbox", 5],
      ["UpdateEditMessage", 5],
    ])
    expect(storedPts(publisher)).toBe(102)
  })

  it("does not advance the state while replayed events cannot be delivered", async () => {
    const client = createFakeClient()
    const publisher = createFakePublisher({
      [STATE_KEY]: JSON.stringify({ pts: 100, qts: 0, date: 1_000, savedAt: Date.now() }),
    })
    client.invoke.mockResolvedValue(differenceWithMessage(7, 101))
    const catchUp = await attach(client, publisher)
    dispatchUpdate.mockImplementationOnce(async () => {
      catchUp.reportUndelivered("no_subscribers", 7)
    })

    await catchUp.run("startup")
    expect(storedPts(publisher)).toBe(100)

    // Bridge is back: the next tick retries the replay and commits.
    await catchUp.tick()
    expect(dispatchUpdate).toHaveBeenCalledTimes(2)
    expect(storedPts(publisher)).toBe(101)
  })

  it("commits periodic snapshots one tick late and skips them after an undelivered event", async () => {
    const client = createFakeClient()
    const publisher = createFakePublisher()
    client.invoke.mockResolvedValueOnce(serverState(100))
    const catchUp = await attach(client, publisher)
    await catchUp.run("startup")
    expect(storedPts(publisher)).toBe(100)

    client.invoke.mockResolvedValueOnce(serverState(110))
    await catchUp.tick()
    expect(storedPts(publisher)).toBe(100)

    client.invoke.mockResolvedValueOnce(serverState(120))
    await catchUp.tick()
    expect(storedPts(publisher)).toBe(110)

    catchUp.reportUndelivered("failed", 9)
    client.invoke.mockResolvedValueOnce(
      new Api.updates.DifferenceEmpty({ date: 1_002, seq: 3 })
    )
    await catchUp.tick()
    // Pending snapshot (120) was discarded; a catch-up ran from the committed 110 instead.
    expect((client.invoke.mock.calls.at(-1)?.[0] as Api.updates.GetDifference).pts).toBe(110)
    expect(storedPts(publisher)).toBe(110)
  })
})

describe("telegram-service safeRedisPublish", () => {
  it("reports delivery outcomes and retries transient failures", async () => {
    const { safeRedisPublish } = await import("../../telegram-service/utils/redis")
    const publish = vi.fn()
    const publisher = { publish } as unknown as Redis

    publish.mockResolvedValueOnce(1)
    await expect(safeRedisPublish(publisher, "ch", "m")).resolves.toBe("delivered")

    publish.mockResolvedValueOnce(0)
    await expect(safeRedisPublish(publisher, "ch", "m")).resolves.toBe("no_subscribers")

    publish.mockRejectedValueOnce(new Error("Connection is closed")).mockResolvedValueOnce(2)
    await expect(safeRedisPublish(publisher, "ch", "m", { retries: 1 })).resolves.toBe("delivered")

    publish.mockRejectedValueOnce(new Error("Connection is closed"))
    await expect(safeRedisPublish(publisher, "ch", "m", { retries: 0 })).resolves.toBe("failed")

    await expect(safeRedisPublish(null, "ch", "m")).resolves.toBe("failed")
  })
})
