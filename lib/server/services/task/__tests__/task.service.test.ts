import { beforeEach, describe, expect, it, vi } from "vitest"

const taskFindManyMock = vi.fn()
const taskUpdateManyMock = vi.fn()
const notificationCreateManyMock = vi.fn()
const sendRealtimeNotificationMock = vi.fn()

const transactionClientMock = {
  notification: {
    createMany: notificationCreateManyMock,
  },
  task: {
    updateMany: taskUpdateManyMock,
  },
}

const prismaMock = {
  task: {
    findMany: taskFindManyMock,
  },
  $transaction: vi.fn(async <T>(callback: (tx: typeof transactionClientMock) => Promise<T>) => callback(transactionClientMock)),
}

vi.mock("@/lib/server/db", () => ({
  prisma: prismaMock,
}))

vi.mock("@/lib/server/pusher", () => ({
  sendRealtimeNotification: sendRealtimeNotificationMock,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
  },
}))

describe("processTaskReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    taskFindManyMock.mockResolvedValue([
      {
        id: "task-1",
        title: "Qo'ng'iroq qilish",
        reminderAt: new Date("2026-03-12T09:30:00.000Z"),
        dueAt: new Date("2026-03-12T10:00:00.000Z"),
        workspaceId: "ws-1",
        ownerId: "user-1",
        owner: { id: "user-1", name: "Owner" },
      },
    ])
    notificationCreateManyMock.mockResolvedValue({ count: 1 })
    taskUpdateManyMock.mockResolvedValue({ count: 1 })
    sendRealtimeNotificationMock.mockResolvedValue(undefined)
  })

  it("creates reminder notifications with deterministic dedupe keys and updates reminderSent atomically", async () => {
    const { processTaskReminders } = await import("@/lib/server/services/task/task.service")

    const processedCount = await processTaskReminders()

    expect(processedCount).toBe(1)
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1)
    expect(notificationCreateManyMock).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          workspaceId: "ws-1",
          userId: "user-1",
          dedupeKey: "task_reminder:task-1:2026-03-12T09:30:00.000Z",
          type: "task_reminder",
        }),
      ],
      skipDuplicates: true,
    })
    expect(taskUpdateManyMock).toHaveBeenCalledWith({
      where: {
        id: { in: ["task-1"] },
        reminderSent: false,
      },
      data: { reminderSent: true },
    })
    expect(sendRealtimeNotificationMock).toHaveBeenCalledTimes(1)
  })
})
