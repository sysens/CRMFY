import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const model = () => ({
  findMany: vi.fn().mockResolvedValue([]),
  deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
})

const prismaMock = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof model> | ReturnType<typeof vi.fn>>)

vi.mock("@/lib/server/db", () => ({ prisma: prismaMock }))
vi.mock("@/lib/server/cron-auth", () => ({ verifyCronAuth: vi.fn(() => null) }))
vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

const RETENTION_MODELS = [
  "session",
  "refreshToken",
  "passwordResetToken",
  "onboardingToken",
  "outboxEvent",
  "notification",
  "webhookLog",
] as const

function resetPrisma() {
  for (const key of Object.keys(prismaMock)) delete prismaMock[key]
  for (const name of RETENTION_MODELS) prismaMock[name] = model()
  // Must never be touched by the cleanup cron any more.
  prismaMock.timelineEvent = model()
  prismaMock.deal = model()
  prismaMock.contact = model()
  prismaMock.task = model()
  prismaMock.$transaction = vi.fn()
}

function m(name: string) {
  return prismaMock[name] as ReturnType<typeof model>
}

describe("GET /api/cron/cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetPrisma()
  })

  it("only applies safe retention and never deletes timeline events or business records", async () => {
    m("session").findMany.mockResolvedValueOnce([{ id: "s1" }, { id: "s2" }])
    m("session").deleteMany.mockResolvedValueOnce({ count: 2 })
    m("webhookLog").findMany.mockResolvedValueOnce([{ id: "w1" }])
    m("webhookLog").deleteMany.mockResolvedValueOnce({ count: 1 })

    const { GET } = await import("@/app/api/cron/cleanup/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/cron/cleanup"))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.cleaned.expiredSessions).toBe(2)
    expect(body.cleaned.webhookLogs).toBe(1)
    expect(m("session").deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1", "s2"] }, expiresAt: { lt: expect.any(Date) } },
    })

    for (const forbidden of ["timelineEvent", "deal", "contact", "task"]) {
      expect(m(forbidden).deleteMany).not.toHaveBeenCalled()
    }
    expect(prismaMock.$transaction).not.toHaveBeenCalled()
  })

  it("deletes in id batches and stops at a partial batch", async () => {
    const fullBatch = Array.from({ length: 1000 }, (_, i) => ({ id: `n${i}` }))
    m("notification").findMany
      .mockResolvedValueOnce(fullBatch)
      .mockResolvedValueOnce([{ id: "last" }])
    m("notification").deleteMany
      .mockResolvedValueOnce({ count: 1000 })
      .mockResolvedValueOnce({ count: 1 })

    const { GET } = await import("@/app/api/cron/cleanup/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/cron/cleanup"))
    const body = await response.json()

    expect(body.cleaned.readNotifications).toBe(1001)
    expect(m("notification").findMany).toHaveBeenCalledTimes(2)
    expect(m("notification").findMany.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        where: { isRead: true, createdAt: { lt: expect.any(Date) } },
        take: 1000,
      })
    )
  })

  it("keeps expired onboarding tokens of users who never activated their account", async () => {
    m("onboardingToken").findMany.mockResolvedValueOnce([{ id: "t1" }])
    m("onboardingToken").deleteMany.mockResolvedValueOnce({ count: 1 })

    const { GET } = await import("@/app/api/cron/cleanup/route")
    await GET(new NextRequest("http://localhost:3000/api/cron/cleanup"))

    // Every branch needs proof of activation; a lone expired unused token matches none of them.
    const activatedOnly = {
      expiresAt: { lt: expect.any(Date) },
      OR: [
        { usedAt: { not: null }, user: { onboardingTokens: { none: { usedAt: null } } } },
        { usedAt: null, user: { onboardingTokens: { some: { usedAt: { not: null } } } } },
        { usedAt: null, user: { passwordResetTokens: { some: { usedAt: { not: null } } } } },
      ],
    }
    expect(m("onboardingToken").findMany).toHaveBeenCalledWith(expect.objectContaining({ where: activatedOnly }))
    expect(m("onboardingToken").deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["t1"] }, ...activatedOnly } })
    // A used reset token is the proof of activation, so it must still exist when this step runs.
    expect(m("onboardingToken").findMany.mock.invocationCallOrder[0]).toBeLessThan(
      m("passwordResetToken").findMany.mock.invocationCallOrder[0]
    )
  })

  it("isolates step failures so other steps still run", async () => {
    m("session").findMany.mockRejectedValueOnce(new Error("db down"))
    m("outboxEvent").findMany.mockResolvedValueOnce([{ id: "o1" }])
    m("outboxEvent").deleteMany.mockResolvedValueOnce({ count: 1 })

    const { GET } = await import("@/app/api/cron/cleanup/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/cron/cleanup"))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.success).toBe(false)
    expect(body.errors).toEqual(["expiredSessions"])
    expect(body.cleaned.processedOutboxEvents).toBe(1)
    expect(m("outboxEvent").deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["o1"] }, status: "PROCESSED", updatedAt: { lt: expect.any(Date) } },
    })
  })
})
