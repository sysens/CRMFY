import { beforeEach, describe, expect, it, vi } from "vitest"

type StoredCall = {
  recordingUtelUrl: string | null
  recordingUrl: string | null
  recordingRetryCount: number
  recordingNextRetryAt?: Date | null
  recordingLastError?: string | null
}

const mocks = vi.hoisted(() => ({
  keys: new Set<string>(),
  call: null as unknown as Record<string, unknown>,
  persist: vi.fn(),
  recordingProjection: vi.fn(async () => {}),
  download: vi.fn(),
  uploadFile: vi.fn(async (_buffer: Buffer, key: string) => `https://files.test/${key}`),
  callFindMany: vi.fn(),
}))

vi.mock("@/lib/server/queue", () => ({ createQueue: () => ({ add: vi.fn() }) }))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    utelAccount: { findFirst: vi.fn(async () => account) },
    webhookIdempotency: {
      create: vi.fn(async ({ data }: { data: { externalEventId: string } }) => {
        if (mocks.keys.has(data.externalEventId)) {
          throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "test" })
        }
        mocks.keys.add(data.externalEventId)
      }),
      deleteMany: vi.fn(async ({ where }: { where: { externalEventId: string } }) => {
        mocks.keys.delete(where.externalEventId)
      }),
    },
    call: {
      findFirst: vi.fn(async () => (mocks.call.recordingUrl ? null : { ...mocks.call })),
      findMany: mocks.callFindMany,
      updateMany: vi.fn(async ({ where, data }: { where: StoredCall; data: StoredCall }) => {
        if (mocks.call.recordingUrl || where.recordingRetryCount !== mocks.call.recordingRetryCount) return { count: 0 }
        mocks.call = {
          ...mocks.call,
          recordingRetryCount: where.recordingRetryCount + 1,
          recordingNextRetryAt: data.recordingNextRetryAt,
        }
        return { count: 1 }
      }),
      update: vi.fn(async ({ data }: { data: Partial<StoredCall> }) => {
        mocks.call = { ...mocks.call, ...data }
      }),
    },
  },
}))
vi.mock("@/lib/server/storage", () => ({ uploadFile: mocks.uploadFile }))
vi.mock("@/lib/server/utel/projection", () => ({
  persistUtelCallProjection: mocks.persist,
  updateUtelRecordingProjection: mocks.recordingProjection,
  toInputJson: (value: unknown) => value,
}))
vi.mock("@/lib/server/utel/service", () => ({
  withUtelToken: (_account: unknown, request: (token: string) => Promise<unknown>) => request("token"),
}))
vi.mock("@/lib/server/utel/client", () => ({
  utelDownloadRecording: mocks.download,
  recordingFileExtension: () => "mp3",
}))

import { Prisma } from "@prisma/client"
import { processPendingUtelRecordings, processUtelWebhook } from "@/lib/server/utel/webhook-handler"
import { processUtelWebhookRetryJob } from "@/lib/server/utel/webhook-retry"
import type { UtelWebhookData } from "@/lib/server/utel/types"

const account = {
  workspaceId: "ws-1",
  channelAccountId: "ca-1",
  domain: "cc999.utel.uz",
  accessTokenEncrypted: "encrypted",
  defaultOwnerUserId: null,
  defaultExtension: "100",
}

const send = (name: UtelWebhookData["name"], extra: Record<string, unknown> = {}, time = "12:00:00") =>
  processUtelWebhook({
    account: account as Parameters<typeof processUtelWebhook>[0]["account"],
    payload: {
      time,
      data: { name, domain: "cc999.utel.uz", call: { id: "call-1", src: "998901112233", dst: "100" }, ...extra } as UtelWebhookData,
    },
  })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.keys.clear()
  mocks.call = { recordingUtelUrl: "https://storage.utel.uz/rec.mp3", recordingUrl: null, recordingRetryCount: 0 }
  mocks.persist.mockResolvedValue({ callId: "db-call-1", conversationId: "conv-1", messageId: "msg-1" })
})

describe("Utel webhook deduplication", () => {
  it("processes every ring and transfer leg of one call, but the same delivery only once", async () => {
    await send("call_blind_transferred", { to: "101" })
    await send("call_blind_transferred", { to: "102" })
    await expect(send("call_blind_transferred", { to: "102" })).resolves.toMatchObject({ reason: "duplicate" })

    expect(mocks.persist).toHaveBeenCalledTimes(2)
  })

  it("keeps one call_ended per call even when the payload differs", async () => {
    await send("call_ended")
    await expect(send("call_ended", {}, "12:00:05")).resolves.toMatchObject({ reason: "duplicate" })
  })

  it("accepts the event again after a temporary failure", async () => {
    mocks.persist.mockRejectedValueOnce(new Error("db down"))

    await expect(send("call_ended")).rejects.toThrow("db down")
    await expect(send("call_ended")).resolves.toMatchObject({ callId: "db-call-1" })
  })

  it("saves a queued event even when the failed attempt left its key behind", async () => {
    mocks.keys.add("call-1:call_ended")
    await processUtelWebhookRetryJob({
      accountId: "ua-1",
      payload: { time: "12:00:00", data: { name: "call_ended", domain: "cc999.utel.uz", call: { id: "call-1" } } as UtelWebhookData },
    })
    expect(mocks.persist).toHaveBeenCalledTimes(1)
  })

  it("passes the default extension of the account on", async () => {
    await send("call_ended")
    expect(mocks.persist.mock.lastCall?.[0].account.defaultExtension).toBe("100")
  })
})

describe("Utel recording retries", () => {
  beforeEach(() => {
    mocks.callFindMany.mockResolvedValue([
      { id: "db-call-1", channelAccount: { utelAccount: { ...account } } },
    ])
  })

  it("stores the recording on a later attempt and waits longer after every failure", async () => {
    mocks.download.mockRejectedValueOnce(new Error("not ready")).mockRejectedValueOnce(new Error("not ready"))
    const waitMinutes = () => Math.round(((mocks.call.recordingNextRetryAt as Date).getTime() - Date.now()) / 60_000)

    await expect(processPendingUtelRecordings()).resolves.toBe(0)
    expect(mocks.call).toMatchObject({ recordingRetryCount: 1, recordingLastError: "not ready" })
    expect(waitMinutes()).toBe(5)
    await processPendingUtelRecordings()
    expect(waitMinutes()).toBe(10)

    mocks.download.mockResolvedValueOnce({ buffer: Buffer.from("x"), contentType: "audio/mpeg" })
    await expect(processPendingUtelRecordings()).resolves.toBe(1)
    expect(mocks.call).toMatchObject({
      recordingUrl: "https://files.test/utel-recordings/ws-1/db-call-1.mp3",
      recordingLastError: null,
    })
    expect(mocks.recordingProjection).toHaveBeenCalledTimes(1)
  })

  it("selects only due recordings of working accounts below the attempt limit", async () => {
    mocks.callFindMany.mockResolvedValue([])
    await processPendingUtelRecordings()

    expect(mocks.callFindMany.mock.lastCall?.[0].where).toMatchObject({
      recordingUrl: null,
      recordingUtelUrl: { not: null },
      recordingRetryCount: { lt: 8 },
      channelAccount: { utelAccount: { status: "connected" } },
    })
  })
})
