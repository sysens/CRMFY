import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  uploadFile: vi.fn(async (_buffer: Buffer, key: string) => `https://files.test/${key}`),
  broadcastConversationUpdated: vi.fn(async () => {}),
  lookup: vi.fn(),
  fetch: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({ prisma: { message: { findFirst: mocks.findFirst, update: mocks.update } } }))
vi.mock("@/lib/server/queue", () => ({ createQueue: () => ({ add: vi.fn() }) }))
vi.mock("@/lib/server/realtime", () => ({ broadcastConversationUpdated: mocks.broadcastConversationUpdated }))
vi.mock("@/lib/server/storage", () => ({
  uploadFile: mocks.uploadFile,
  generateUnguessableStorageSegment: () => "random",
}))
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }))

import { processSipRecordingJob } from "@/lib/server/telephony/sip-recording"

const job = {
  workspaceId: "ws-1",
  conversationId: "conv-1",
  messageId: "msg-1",
  recordingUrl: "https://records.example.com/abc",
}

beforeEach(() => {
  vi.clearAllMocks()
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
