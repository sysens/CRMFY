import { beforeEach, describe, expect, it, vi } from "vitest"

const taskFindManyMock = vi.fn()
const taskUpdateManyMock = vi.fn()
const taskUpdateMock = vi.fn()
const taskFindFirstMock = vi.fn()
const notificationCreateManyAndReturnMock = vi.fn()
const notificationUpdateManyMock = vi.fn()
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
  notification: {
    createManyAndReturn: notificationCreateManyAndReturnMock,
    updateMany: notificationUpdateManyMock,
  },
  task: {
    findMany: taskFindManyMock,
    update: taskUpdateMock,
    updateMany: taskUpdateManyMock,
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

  it("moves the reminder together with the due date", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")
    const dueAt = new Date("2026-03-12T10:00:00.000Z")
    const existing = { reminderAt: new Date("2026-03-12T09:30:00.000Z"), dueAt }
    const updatedData = () => taskUpdateMock.mock.calls.at(-1)?.[0].data as Record<string, unknown>

    // O'tmishga surilgan eslatma qayta yuborilmaydi
    await taskService.update("task-1", "ws-1", { dueAt: new Date("2026-03-10T10:00:00.000Z") }, existing)
    expect(updatedData().reminderAt).toEqual(new Date("2026-03-10T09:30:00.000Z"))
    expect(updatedData()).not.toHaveProperty("reminderSent")

    await taskService.update("task-1", "ws-1", { dueAt: new Date("2999-03-12T10:00:00.000Z") }, existing)
    expect(updatedData()).toMatchObject({ reminderAt: new Date("2999-03-12T09:30:00.000Z"), reminderSent: false })

    // Aniq berilgan eslatma surilmaydi
    await taskService.update("task-1", "ws-1", { dueAt: new Date("2999-03-12T10:00:00.000Z"), reminderAt: null }, existing)
    expect(updatedData().reminderAt).toBeNull()
  })

  it("replaces assignees only when explicitly provided", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")

    await taskService.update("task-1", "ws-1", { assigneeIds: [] })

    const updateArgs = taskUpdateMock.mock.calls[0][0] as { data: Record<string, unknown> }
    expect(updateArgs.data.assignees).toEqual({ set: [] })
  })
})

describe("TaskService.complete", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("does not let a missed reminder fire when the task is reopened", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")

    await taskService.complete("task-1", "ws-1", true)
    expect(taskUpdateManyMock).not.toHaveBeenCalled()

    await taskService.complete("task-1", "ws-1", false)
    expect(taskUpdateManyMock).toHaveBeenCalledWith({
      where: { id: { in: ["task-1"] }, workspaceId: "ws-1", reminderAt: { lte: expect.any(Date) } },
      data: { reminderSent: true },
    })
    // Avval eslatma o'chiriladi, keyin vazifa ochiladi: orada worker eski eslatmani yubora olmaydi
    expect(taskUpdateManyMock.mock.invocationCallOrder[0]).toBeLessThan(taskUpdateMock.mock.invocationCallOrder[1])
  })
})

describe("the reminder in the bell", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("is read once its task is completed or deleted, not when it is reopened", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")
    const markedRead = {
      where: { workspaceId: "ws-1", type: "task_reminder", isRead: false, link: { in: ["/tasks?id=task-1"] } },
      data: { isRead: true },
    }

    await taskService.complete("task-1", "ws-1", false)
    expect(notificationUpdateManyMock).not.toHaveBeenCalled()

    await taskService.complete("task-1", "ws-1", true)
    await taskService.delete("task-1", "ws-1")
    expect(notificationUpdateManyMock.mock.calls).toEqual([[markedRead], [markedRead]])
  })

  it("does not undo the completion when it cannot be marked as read", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")
    notificationUpdateManyMock.mockRejectedValueOnce(new Error("timeout"))

    await expect(taskService.complete("task-1", "ws-1", true)).resolves.not.toThrow()
    expect(taskUpdateMock).toHaveBeenCalled()
  })
})

describe("TaskService.notifyTaskAssignment", () => {
  it("notifies a person who is assigned to the same task again", async () => {
    vi.useFakeTimers()
    try {
      const { taskService } = await import("@/lib/server/services/task/task.service")
      notificationCreateManyAndReturnMock.mockReset().mockResolvedValue([])
      const input = { workspaceId: "ws-1", taskId: "task-1", title: "Qo'ng'iroq", userIds: ["user-2"] }

      await taskService.notifyTaskAssignment(input)
      vi.advanceTimersByTime(1000)
      await taskService.notifyTaskAssignment(input)

      const keys = notificationCreateManyAndReturnMock.mock.calls.map(([args]) => args.data[0].dedupeKey)
      expect(new Set(keys).size).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("task payload", () => {
  it("does not carry the amount of the linked deal", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")
    taskFindFirstMock.mockReset().mockResolvedValue(null)

    await taskService.findById("task-1", "ws-1")
    expect(taskFindFirstMock.mock.calls[0][0].select.deal).toEqual({ select: { id: true, title: true } })
  })
})

describe("tasks of a deleted lead or contact", () => {
  it("are left out of the lists, the task page and the reminders", async () => {
    const { processTaskReminders, taskService } = await import("@/lib/server/services/task/task.service")
    const { LIVE_PARENT_TASK_WHERE } = await import("@/lib/server/services/task/task.repository")
    taskFindManyMock.mockReset().mockResolvedValue([])
    taskFindFirstMock.mockReset().mockResolvedValue(null)

    await taskService.findMany({ workspaceId: "ws-1", visibleToUserId: "user-1" })
    await taskService.findAllBuckets("ws-1")
    for (const [args] of taskFindManyMock.mock.calls) {
      expect(args.where.AND).toContainEqual(LIVE_PARENT_TASK_WHERE)
    }

    await processTaskReminders()
    expect(taskFindManyMock.mock.calls.at(-1)?.[0].where).toMatchObject(LIVE_PARENT_TASK_WHERE)

    await taskService.findById("task-1", "ws-1")
    expect(taskFindFirstMock.mock.calls[0][0].where).toMatchObject(LIVE_PARENT_TASK_WHERE)
  })
})

describe("buildTaskBaseWhere", () => {
  it("counts a task without a deal in the branch of its owner", async () => {
    const { buildTaskBaseWhere } = await import("@/lib/server/services/dashboard/optimized-stats")

    const where = buildTaskBaseWhere(
      { workspaceId: "ws-1", userId: "user-1", branchIdFilter: "branch-1", canViewAllTasks: true },
      { onlyOpen: true }
    )

    expect(where.AND).toContainEqual({
      OR: expect.arrayContaining([
        { deal: { branchId: "branch-1" } },
        expect.objectContaining({
          branchId: null,
          AND: expect.arrayContaining([
            { owner: { memberships: { some: { workspaceId: "ws-1", branchId: "branch-1" } } } },
          ]),
        }),
      ]),
    })
  })
})

describe("TaskService.findAllBuckets", () => {
  it("returns tasks due after next week in the later bucket, without a gap", async () => {
    const { taskService } = await import("@/lib/server/services/task/task.service")
    taskFindManyMock.mockReset().mockImplementation(async ({ where }: { where: { dueAt: { lt?: Date } } }) =>
      where.dueAt.lt ? [] : [{ id: "task-far" }]
    )

    const { buckets, totals } = await taskService.findAllBuckets("ws-1")

    expect(buckets.later).toEqual([{ id: "task-far" }])
    expect(totals.later).toBe(1)
    const ranges = taskFindManyMock.mock.calls.map(([args]) => args.where.dueAt as { gte?: Date; lt?: Date })
    expect(ranges.slice(1).map((range) => range.gte)).toEqual(ranges.slice(0, -1).map((range) => range.lt))

    // Ustunning keyingi sahifasi xuddi shu oraliqdan davom etadi
    await taskService.findMany({ workspaceId: "ws-1", preset: "later", offset: 200 })
    expect(taskFindManyMock.mock.calls.at(-1)?.[0]).toMatchObject({ where: { dueAt: ranges[4] }, skip: 200 })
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
