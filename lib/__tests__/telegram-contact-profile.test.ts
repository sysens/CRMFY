import { beforeEach, expect, it, vi } from "vitest"

import { maybeDeserialize, serializeRedisValue } from "@/lib/server/redis/serialization"

const store = new Map<string, string>()
const publish = vi.fn()

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
// Same as the real client: stored JSON comes back already parsed.
vi.mock("@/lib/server/redis", () => ({
  withRedisOperationTimeout: (operation: Promise<unknown>) => operation,
  redis: {
    get: async (key: string) => (store.has(key) ? maybeDeserialize(store.get(key)!) : null),
    set: async (key: string, value: unknown, options?: { nx?: boolean }) => {
      if (options?.nx && store.has(key)) return null
      store.set(key, serializeRedisValue(value))
      return "OK"
    },
    setex: async (key: string, _seconds: number, value: unknown) => store.set(key, serializeRedisValue(value)),
    del: async (key: string) => store.delete(key),
  },
}))
vi.mock("@/lib/server/telegram/redis/publisher", () => ({ getReadyPublisher: async () => ({ publish }) }))

beforeEach(() => {
  store.clear()
  publish.mockReset()
})

it("returns the profile photo that the Telegram service uploaded and keeps it in the cache", async () => {
  const { downloadProfilePhoto } = await import("@/lib/server/telegram/client/profile-photo")
  publish.mockImplementation((channel: string, payload: string) => {
    const responseKey = channel.replace("download-profile-photo", "profile-photo-response")
    store.set(`${responseKey}:${JSON.parse(payload).requestId}`, JSON.stringify({ success: true, url: "https://cdn.test/a.jpg" }))
  })

  for (let i = 0; i < 2; i++) {
    expect(await downloadProfilePhoto("acc-1", "ws-1", "42", { timeoutMs: 1_000 })).toMatchObject({ url: "https://cdn.test/a.jpg" })
  }
  expect(publish).toHaveBeenCalledTimes(1)
})

it("asks Telegram for the status of an opened chat at most once a minute", async () => {
  const { getTelegramUserStatus, requestTelegramUserStatus, saveTelegramUserStatus } = await import(
    "@/lib/server/telegram/contact-status"
  )

  await requestTelegramUserStatus("ws-1", "acc-1", "42")
  await requestTelegramUserStatus("ws-1", "acc-1", "42")
  expect(publish).toHaveBeenCalledTimes(1)
  expect(JSON.parse(publish.mock.calls[0][1])).toMatchObject({ channelAccountId: "acc-1", workspaceId: "ws-1", userId: "42" })

  await saveTelegramUserStatus("ws-1", "acc-1", "42", { isOnline: false, lastSeenPeriod: "recently" })
  expect(await getTelegramUserStatus("ws-1", "acc-1", "42")).toEqual({ isOnline: false, lastSeenPeriod: "recently" })
})

it("sends the current status together with the peer info", async () => {
  const { Api } = await import("telegram")
  const { activeClients } = await import("../../telegram-service/state")
  const { handleGetPeerInfo } = await import("../../telegram-service/handlers/get-peer-info")
  const servicePublish = vi.fn(async (_channel: string, _payload: string) => 1)
  const user = { id: 42, firstName: "Vali", status: new Api.UserStatusRecently({}) }
  activeClients.set("acc-1", { connected: true, getEntity: async () => user } as never)

  const request = { channelAccountId: "acc-1", userId: "42", requestId: "r-1" }
  await handleGetPeerInfo({ publish: servicePublish } as never, { ...request, workspaceId: "ws-1" })
  await handleGetPeerInfo({ publish: servicePublish } as never, request)
  activeClients.clear()

  const events = servicePublish.mock.calls.map(([, payload]) => JSON.parse(payload)).filter((event) => event.type === "user_status")
  expect(events).toEqual([expect.objectContaining({ workspaceId: "ws-1", userId: "42", isOnline: false, lastSeenPeriod: "recently" })])
})
