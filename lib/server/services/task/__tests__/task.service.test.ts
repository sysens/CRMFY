import { beforeEach, describe, expect, it, vi } from "vitest"

const taskFindManyMock = vi.fn()
const taskUpdateManyMock = vi.fn()
const taskUpdateMock = vi.fn()
const taskFindFirstMock = vi.fn()
const notificationCreateManyAndReturnMock = vi.fn()
const sendRealtimeNotificationMock = vi.fn()
const bumpDashboardCacheVersionMock = vi.fn()

const transactionClientMock = {
  notification: {
    createManyAndReturn: notificationCreateManyAndReturnMock,
  },
  task: {
    updateMany: taskUpdateManyMock,
  },
}

const prismaMock = {
  task: {
    findMany: taskFindManyMock,
    update: taskUpdateMock,
    findFirst: taskFindFirstMock,
  },
  $transaction: vi.fn(async <T>(callback: (tx: typeof transactionClientMock) => Promise<T>) => callback(transactionClientMock)),
}

vi.mock("@/lib/server/db", () => ({
  prisma: prismaMock,
}))

vi.mock("@/lib/server/pusher", () => ({
  sendRealtimeNotification: sendRealtimeNotificationMock,
}))

vi.mock("@/lib/server/cache", () => ({
  bumpDashboardCacheVersion: bumpDashboardCacheVersionMock,
}))

vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceTimeZone: vi.fn(async () => "Asia/Tashkent"),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
  },
}))

const reminderTask = {
  id: "task-1",
  title: "Qo'ng'iroq qilish",
  reminderAt: new Date("2026-03-12T09:30:00.000Z"),
  workspaceId: "ws-1",
  ownerId: "user-1",
  assignees: [{ id: "user-2" }, { id: "user-1" }],
}

describe("processTaskReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    taskFindManyMock.mockResolvedValue([reminderTask])
    notificationCreateManyAndReturnMock.mockImplementation(async ({ data }: { data: { userId: string }[] }) =>
      data.map((row, index) => ({
        id: `notif-${index}`,
        workspaceId: "ws-1",
        userId: row.userId,
        title: "Vazifa eslatmasi",
        body: "body",
        type: "task_reminder",
        link: "/tasks?id=task-1",
        createdAt: new Date("2026-03-12T09:31:00.000Z"),
      }))
    )
    taskUpdateManyMock.mockResolvedValue({ count: 1 })
    sendRealtimeNotificationMock.mockResolvedValue(undefined)
  })

  it("claims each reminder atomically and notifies the owner and assignees once", async () => {
    const { processTaskReminders } = await import("@/lib/server/services/task/task.service")

    const processedCount = await processTaskReminders()

    expect(processedCount).toBe(1)
    expect(taskUpdateManyMock).toHaveBeenCalledWith({
      where: {
        id: "task-1",
        reminderSent: false,
        reminderAt: reminderTask.reminderAt,
      },
      data: { reminderSent: true },
    })
    expect(notificationCreateManyAndReturnMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            workspaceId: "ws-1",
            userId: "user-1",
            dedupeKey: "task_reminder:task-1:2026-03-12T09:30:00.000Z",
            type: "task_reminder",
          }),
          expect.objectContaining({ userId: "user-2" }),
        ],
        skipDuplicates: true,
      })
    )
    expect(sendRealtimeNotificationMock).toHaveBeenCalledTimes(2)
    expect(sendRealtimeNotificationMock).toHaveBeenCalledWith(
      "ws-1",
      "notification",
      expect.objectContaining({ id: "notif-0", link: "/tasks?id=task-1" }),
      { userId: "user-1" }
    )
  })

  it("does not notify when another process already claimed the reminder", async () => {
    taskUpdateManyMock.mockResolvedValue({ count: 0 })
    const { processTaskReminders } = await import("@/lib/server/services/task/task.service")

    const processedCount = await processTaskReminders()

    expect(processedCount).toBe(0)
    expect(notificationCreateManyAndReturnMock).not.toHaveBeenCalled()
    expect(sendRealtimeNotificationMock).not.toHaveBeenCalled()
  })
})

describe("TaskService.update", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    taskUpdateMock.mockResolvedValue({ id: "task-1" })
    taskFindFirstMock.mockResolvedValue({ id: "task-1" })
  })

  it("does not touch assignees when assigneeIds is not provided", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")

    await taskService.update("task-1", "ws-1", { title: "Yangi nom" })

    const updateArgs = taskUpdateMock.mock.calls[0][0] as { data: Record<string, unknown> }
    expect(updateArgs.data.assignees).toBeUndefined()
    expect(updateArgs.data).not.toHaveProperty("reminderSent")
    expect(bumpDashboardCacheVersionMock).toHaveBeenCalledWith("ws-1")
  })

  it("resets reminderSent when the reminder time changes", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")
    const nextReminder = new Date(Date.now() + 60 * 60 * 1000)

    await taskService.update(
      "task-1",
      "ws-1",
      { reminderAt: nextReminder },
      { reminderAt: new Date("2026-03-12T09:30:00.000Z"), dueAt: new Date("2026-03-12T10:00:00.000Z") }
    )

    const updateArgs = taskUpdateMock.mock.calls[0][0] as { data: Record<string, unknown> }
    expect(updateArgs.data.reminderAt).toEqual(nextReminder)
    expect(updateArgs.data.reminderSent).toBe(false)
  })

  it("replaces assignees only when explicitly provided", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")

    await taskService.update("task-1", "ws-1", { assigneeIds: [] })

    const updateArgs = taskUpdateMock.mock.calls[0][0] as { data: Record<string, unknown> }
    expect(updateArgs.data.assignees).toEqual({ set: [] })
  })
})

describe("buildTaskDateBoundaries", () => {
  it("computes day boundaries in the workspace timezone", async () => {
    const { buildTaskDateBoundaries } = await import("@/lib/server/services/task/task.service")

    // 2026-03-12 21:30 UTC = 2026-03-13 02:30 Asia/Tashkent (UTC+5)
    const boundaries = buildTaskDateBoundaries("Asia/Tashkent", new Date("2026-03-12T21:30:00.000Z"))

    expect(boundaries.startOfToday.toISOString()).toBe("2026-03-12T19:00:00.000Z")
    expect(boundaries.startOfTomorrow.toISOString()).toBe("2026-03-13T19:00:00.000Z")
    expect(boundaries.startOfDayAfterTomorrow.toISOString()).toBe("2026-03-14T19:00:00.000Z")
    expect(boundaries.startOfNextWeek.toISOString()).toBe("2026-03-20T19:00:00.000Z")
  })
})
