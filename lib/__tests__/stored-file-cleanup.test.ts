import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  add: vi.fn(),
  deleteFile: vi.fn(),
  queryRaw: vi.fn(),
  error: vi.fn(),
}))

vi.mock("@/lib/server/queue", () => ({ createQueue: () => ({ add: mocks.add }) }))
vi.mock("@/lib/server/db", () => ({ prisma: { $queryRaw: mocks.queryRaw } }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), error: mocks.error } }))
vi.mock("@/lib/server/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/storage")>()),
  deleteFile: mocks.deleteFile,
}))

import {
  collectDeletableKeys,
  processStoredFileCleanupJob,
  scheduleStoredFileCleanup,
} from "@/lib/server/stored-file-cleanup"

const DOMAIN = "https://files.example.test"

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("R2_PUBLIC_DOMAIN", DOMAIN)
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe("collectDeletableKeys", () => {
  it("finds uploads and contact pictures in text, objects and lists, each once", () => {
    expect(
      collectDeletableKeys(
        [
          { valueString: "pasport.pdf", valueJson: { url: `${DOMAIN}/uploads/ws-1/a.pdf`, text: "pasport.pdf" } },
          { valueString: `${DOMAIN}/uploads/ws-1/b.pdf`, valueJson: null },
          { valueString: null, valueJson: [{ url: `${DOMAIN}/uploads/ws-1/a.pdf` }, "uploads/ws-1/c.pdf"] },
          { avatarUrl: `${DOMAIN}/ws-1/whatsapp/avatars/2026/12/30/x.jpg` },
        ],
        "ws-1"
      )
    ).toEqual([
      "uploads/ws-1/a.pdf",
      "uploads/ws-1/b.pdf",
      "uploads/ws-1/c.pdf",
      "ws-1/whatsapp/avatars/2026/12/30/x.jpg",
    ])
  })

  it.each([
    ["call recording", `${DOMAIN}/sip-recordings/ws-1/a.mp3`],
    ["call recording of the other provider", `${DOMAIN}/utel-recordings/ws-1/a.mp3`],
    ["Telegram call recording", `${DOMAIN}/telegram-recordings/ws-1/a.ogg`],
    ["chat file", `${DOMAIN}/ws-1/telegram/inbound/2026/12/30/a.jpg`],
    ["shared public file", `${DOMAIN}/uploads/public/a.pdf`],
    ["file of another workspace", `${DOMAIN}/uploads/ws-2/a.pdf`],
    ["picture of another workspace", `${DOMAIN}/ws-2/telegram/avatars/a.jpg`],
    ["link to another site", "https://other.example.test/uploads/ws-1/a.pdf"],
    ["site whose name only starts like ours", `${DOMAIN}.other.test/uploads/ws-1/a.pdf`],
    ["path that leaves the folder", `${DOMAIN}/uploads/ws-1/../ws-2/a.pdf`],
    ["key that JSON text spells differently", `${DOMAIN}/uploads/ws-1/a"b.pdf`],
  ])("leaves out a %s", (_name, url) => {
    expect(collectDeletableKeys([{ valueJson: { url } }], "ws-1")).toEqual([])
  })

  it("finds nothing when the public address of the storage is not set", () => {
    vi.stubEnv("R2_PUBLIC_DOMAIN", "")
    expect(collectDeletableKeys(["uploads/ws-1/a.pdf"], "ws-1")).toEqual([])
  })
})

describe("scheduleStoredFileCleanup", () => {
  it("does nothing without files", async () => {
    await scheduleStoredFileCleanup("ws-1")
    await scheduleStoredFileCleanup("ws-1", [])
    expect(mocks.add).not.toHaveBeenCalled()
  })

  it("splits many files between jobs without losing one", async () => {
    const keys = Array.from({ length: 120 }, (_, index) => `uploads/ws-1/${index}.pdf`)
    await scheduleStoredFileCleanup("ws-1", keys)
    expect(mocks.add.mock.calls.map((call) => call[1].keys.length)).toEqual([50, 50, 20])
    expect(mocks.add.mock.calls.flatMap((call) => call[1].keys)).toEqual(keys)
  })

  it("keeps the keys in the log when the queue is down, and does not fail the finished purge", async () => {
    mocks.add.mockRejectedValue(new Error("redis down"))
    await expect(scheduleStoredFileCleanup("ws-1", ["uploads/ws-1/a.pdf"])).resolves.toBeUndefined()
    expect(mocks.error).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: "ws-1", keys: ["uploads/ws-1/a.pdf"] }),
      expect.any(String)
    )
  })
})

describe("processStoredFileCleanupJob", () => {
  it("deletes only the files no other record uses", async () => {
    mocks.queryRaw.mockResolvedValue([{ key: "uploads/ws-1/used.pdf" }])
    await processStoredFileCleanupJob({
      workspaceId: "ws-1",
      keys: ["uploads/ws-1/free.pdf", "uploads/ws-1/used.pdf"],
    })
    expect(mocks.deleteFile.mock.calls).toEqual([["uploads/ws-1/free.pdf"]])
  })

  it("deletes nothing when it cannot tell which files are in use", async () => {
    mocks.queryRaw.mockRejectedValue(new Error("db down"))
    await expect(
      processStoredFileCleanupJob({ workspaceId: "ws-1", keys: ["uploads/ws-1/a.pdf"] })
    ).rejects.toThrow("db down")
    expect(mocks.deleteFile).not.toHaveBeenCalled()
  })

  it("goes on after one failed file and asks for a retry", async () => {
    mocks.queryRaw.mockResolvedValue([])
    mocks.deleteFile.mockRejectedValueOnce(new Error("storage down"))
    await expect(
      processStoredFileCleanupJob({ workspaceId: "ws-1", keys: ["uploads/ws-1/a.pdf", "uploads/ws-1/b.pdf"] })
    ).rejects.toThrow("storage down")
    expect(mocks.deleteFile).toHaveBeenCalledTimes(2)
  })
})
