import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  uploadFile: vi.fn(async (_buffer: Buffer, key: string) => `https://files.test/${key}`),
  broadcastConversationUpdated: vi.fn(async () => {}),
  lookup: vi.fn(),
  fetch: vi.fn(),
  queueAdd: vi.fn(async (_name: string, _job: Record<string, unknown>, _options: { delay: number }) => "job-1"),
  redis: new Map<string, unknown>(),
  redisSet: vi.fn(),
  emitEventOrThrow: vi.fn(async () => {}),
  recordTimelineEvent: vi.fn(async () => null),
}))

vi.mock("@/lib/server/db", () => ({ prisma: { message: { findFirst: mocks.findFirst, update: mocks.update } } }))
vi.mock("@/lib/server/queue", () => ({ createQueue: () => ({ add: mocks.queueAdd }) }))
vi.mock("@/lib/server/events", () => ({
  emitEventOrThrow: mocks.emitEventOrThrow,
  recordTimelineEvent: mocks.recordTimelineEvent,
}))
vi.mock("@/lib/server/redis", () => ({
  redis: { get: async (key: string) => mocks.redis.get(key) ?? null, set: mocks.redisSet },
}))
vi.mock("@/lib/server/realtime", () => ({ broadcastConversationUpdated: mocks.broadcastConversationUpdated }))
vi.mock("@/lib/server/storage", () => ({
  uploadFile: mocks.uploadFile,
  generateUnguessableStorageSegment: () => "random",
}))
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }))

import { processSipRecordingJob, scheduleSipMissedCall } from "@/lib/server/telephony/sip-recording"

const job = {
  workspaceId: "ws-1",
  conversationId: "conv-1",
  messageId: "msg-1",
  recordingUrl: "https://records.example.com/abc",
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.redis.clear()
  mocks.redisSet.mockImplementation(async (key: string, value: unknown) => mocks.redis.set(key, value))
  vi.stubGlobal("fetch", mocks.fetch)
  mocks.findFirst.mockResolvedValue({ id: "msg-1" })
  mocks.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }])
  mocks.fetch.mockResolvedValue(new Response("audio", { headers: { "content-type": "audio/mpeg" } }))
})

it("stores the recording on the call message without sending any credentials", async () => {
  await processSipRecordingJob(job)

  expect(mocks.fetch.mock.calls[0]?.[1].headers).not.toHaveProperty("Authorization")
  expect(mocks.update).toHaveBeenCalledWith({
    where: { id: "msg-1" },
    data: { mediaUrl: "https://files.test/sip-recordings/ws-1/random.mp3", mediaType: "audio/mpeg" },
  })
  expect(mocks.broadcastConversationUpdated).toHaveBeenCalledTimes(1)
})

it("skips a recording that is already stored", async () => {
  mocks.findFirst.mockResolvedValue(null)
  await processSipRecordingJob(job)
  expect(mocks.fetch).not.toHaveBeenCalled()
})

it("never requests an address inside the private network and fails so the queue retries", async () => {
  mocks.lookup.mockResolvedValue([{ address: "10.0.0.7", family: 4 }])
  await expect(processSipRecordingJob(job)).rejects.toThrow(/blocked_ip/)
  expect(mocks.fetch).not.toHaveBeenCalled()
  expect(mocks.update).not.toHaveBeenCalled()
})

describe("missed call waiting for the next operator", () => {
  const target = { workspaceId: "ws-1", entityType: "conversation" as const, entityId: "conv-1" }
  const missedCall = {
    workspaceId: "ws-1",
    messageId: "msg-1",
    event: { ...target, name: "call.missed", payload: {} },
    timeline: { ...target, type: "call.missed", payload: {} },
  }
  const queuedJob = (index: number) =>
    mocks.queueAdd.mock.calls[index]![1] as Parameters<typeof processSipRecordingJob>[0]

  it("reports a call that stayed missed once", async () => {
    await scheduleSipMissedCall(missedCall, 60_000)
    expect(mocks.queueAdd.mock.calls[0]![2]).toMatchObject({ delay: 60_000 })
    expect(mocks.emitEventOrThrow).not.toHaveBeenCalled()

    await processSipRecordingJob(queuedJob(0))
    await scheduleSipMissedCall(missedCall, 60_000)

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: "msg-1", workspaceId: "ws-1", callType: "missed" },
      select: { id: true },
    })
    expect(mocks.emitEventOrThrow).toHaveBeenCalledExactlyOnceWith(missedCall.event)
    expect(mocks.recordTimelineEvent).toHaveBeenCalledExactlyOnceWith(missedCall.timeline)
    expect(mocks.queueAdd).toHaveBeenCalledTimes(1)
  })

  it("stays silent when another operator answered", async () => {
    await scheduleSipMissedCall(missedCall, 60_000)
    mocks.findFirst.mockResolvedValue(null)
    await processSipRecordingJob(queuedJob(0))

    expect(mocks.emitEventOrThrow).not.toHaveBeenCalled()
  })

  it("leaves the report to the newest leg of the call", async () => {
    await scheduleSipMissedCall(missedCall, 60_000)
    await scheduleSipMissedCall(missedCall, 180_000)

    await processSipRecordingJob(queuedJob(0))
    expect(mocks.emitEventOrThrow).not.toHaveBeenCalled()
    await processSipRecordingJob(queuedJob(1))
    expect(mocks.emitEventOrThrow).toHaveBeenCalledTimes(1)
  })

  it("still reports the call when the marker could not be saved", async () => {
    mocks.redisSet.mockRejectedValue(new Error("redis down"))
    await scheduleSipMissedCall(missedCall, 60_000)
    await processSipRecordingJob(queuedJob(0))

    expect(mocks.emitEventOrThrow).toHaveBeenCalledTimes(1)
  })

  it("fails so the queue retries when the event was not accepted", async () => {
    await scheduleSipMissedCall(missedCall, 60_000)
    mocks.emitEventOrThrow.mockRejectedValueOnce(new Error("queue down"))

    await expect(processSipRecordingJob(queuedJob(0))).rejects.toThrow("queue down")
    await processSipRecordingJob(queuedJob(0))
    expect(mocks.recordTimelineEvent).toHaveBeenCalledTimes(1)
  })
})
