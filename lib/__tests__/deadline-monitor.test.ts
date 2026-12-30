import { beforeEach, describe, expect, it, vi } from "vitest"

const { findMany, updateMany, emitEventOrThrow } = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  emitEventOrThrow: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({ prisma: { applicationDeadline: { findMany, updateMany } } }))
vi.mock("@/lib/server/events", () => ({ emitEventOrThrow }))

import { processApproachingDeadlines } from "@/lib/server/services/deadline-monitor.service"

const NOW = new Date("2026-05-01T09:00:00.000Z")
const DEADLINE = {
  id: "deadline-1",
  workspaceId: "ws-1",
  applicationId: "app-1",
  type: "DOCUMENT_SUBMISSION",
  title: "Pasport",
  dueDate: new Date("2026-05-03T09:00:00.000Z"),
}

describe("processApproachingDeadlines", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findMany.mockResolvedValue([DEADLINE])
    updateMany.mockResolvedValue({ count: 1 })
    emitEventOrThrow.mockResolvedValue(undefined)
  })

  it("announces an open deadline that is due within three days once", async () => {
    expect(await processApproachingDeadlines(NOW)).toBe(1)

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isCompleted: false,
          reminderSent: false,
          dueDate: { gt: NOW, lte: new Date("2026-05-04T09:00:00.000Z") },
        },
      })
    )
    expect(emitEventOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({ name: "deadline.approaching", workspaceId: "ws-1", entityId: "deadline-1" })
    )
  })

  it("skips a deadline that another process already claimed", async () => {
    updateMany.mockResolvedValue({ count: 0 })

    expect(await processApproachingDeadlines(NOW)).toBe(0)
    expect(emitEventOrThrow).not.toHaveBeenCalled()
  })

  it("releases the claim when the event could not be queued", async () => {
    emitEventOrThrow.mockRejectedValue(new Error("redis down"))

    await expect(processApproachingDeadlines(NOW)).rejects.toThrow("redis down")
    expect(updateMany).toHaveBeenLastCalledWith({ where: { id: "deadline-1" }, data: { reminderSent: false } })
  })
})
