import { beforeEach, describe, expect, it, vi } from "vitest"
import { Prisma } from "@prisma/client"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  emitEvent: vi.fn(async () => undefined),
  db: {
    application: { findFirst: vi.fn(), update: vi.fn(async () => ({ id: "app-1" })) },
    visaApplication: { findFirst: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
    applicationDeadline: { findFirst: vi.fn(), update: vi.fn(async () => ({ id: "deadline-1" })) },
  },
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, context: unknown, params?: { id: string }) => Promise<Response>) =>
    (req: NextRequest, params?: { id: string }) =>
      handler(req, { user: { id: "user-1" }, member: { role: "admin" }, workspace: { id: "ws-1" }, db: mocks.db }, params),
}))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/mention-notifications", () => ({ createMentionNotifications: vi.fn() }))
vi.mock("@/lib/server/events", () => ({ emitEvent: mocks.emitEvent }))
vi.mock("@/lib/server/audit-logger", () => ({ AuditAction: {}, createAuditLog: vi.fn() }))

import { PATCH as patchApplication } from "@/app/api/applications/[id]/route"
import { PATCH as patchVisa } from "@/app/api/applications/[id]/visa/route"
import { PATCH as patchDeadline } from "@/app/api/applications/[id]/deadlines/route"

type Handler = (req: NextRequest, params?: { id: string }) => Promise<Response>

const patch = (handler: unknown, body: unknown, query = "") =>
  (handler as Handler)(
    new NextRequest(`http://localhost/api/applications/app-1${query}`, { method: "PATCH", body: JSON.stringify(body) }),
    { id: "app-1" }
  )

describe("application events for workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.db.application.findFirst.mockResolvedValue({
      id: "app-1",
      status: "PREPARING",
      notes: null,
      contact: { name: "Ali" },
      university: { name: "U" },
      program: { name: "P" },
    })
    mocks.db.visaApplication.findFirst.mockResolvedValue({ id: "visa-1", status: "NOT_STARTED" })
    mocks.db.applicationDeadline.findFirst.mockResolvedValue({
      id: "deadline-1",
      isCompleted: false,
      dueDate: new Date("2026-05-01T00:00:00.000Z"),
    })
  })

  it("announces a changed application status, but not an unchanged one", async () => {
    await patch(patchApplication, { status: "PREPARING" })
    expect(mocks.emitEvent).not.toHaveBeenCalled()

    await patch(patchApplication, { status: "SUBMITTED" })
    expect(mocks.emitEvent).toHaveBeenCalledTimes(1)
    expect(mocks.emitEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "application.status_changed",
        workspaceId: "ws-1",
        entityId: "app-1",
        payload: expect.objectContaining({ fromStatus: "PREPARING", toStatus: "SUBMITTED", actorUserId: "user-1" }),
      })
    )
  })

  it("removes the dates of a wrong move when the application goes back", async () => {
    mocks.db.application.findFirst.mockResolvedValue({
      id: "app-1",
      status: "ACCEPTED",
      notes: null,
      submittedAt: new Date("2026-01-01T00:00:00.000Z"),
      acceptedAt: new Date("2026-02-01T00:00:00.000Z"),
      rejectedAt: null,
      contact: { name: "Ali" },
      university: { name: "U" },
      program: { name: "P" },
    })

    await patch(patchApplication, { status: "PREPARING" })

    expect(mocks.db.application.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PREPARING", submittedAt: null, acceptedAt: null, rejectedAt: null }),
      })
    )
  })

  it("explains why a cancelled application cannot be reopened next to an active one", async () => {
    mocks.db.application.update.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" })
    )

    const response = await patch(patchApplication, { status: "PREPARING" })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      error: "Bu talaba uchun ushbu dastur bo'yicha faol ariza allaqachon mavjud",
    })
  })

  it("announces a changed visa status with the visa id", async () => {
    await patch(patchVisa, { notes: "izoh" })
    expect(mocks.emitEvent).not.toHaveBeenCalled()

    await patch(patchVisa, { status: "SUBMITTED" })
    expect(mocks.emitEvent).toHaveBeenCalledTimes(1)
    expect(mocks.emitEvent).toHaveBeenCalledWith(
      expect.objectContaining({ name: "visa.status_changed", entityId: "visa-1" })
    )
  })

  it("compares a new visa end date with the stored start date", async () => {
    mocks.db.visaApplication.findFirst.mockResolvedValue({
      id: "visa-1",
      status: "APPROVED",
      visaValidFrom: new Date("2026-05-01T12:00:00.000Z"),
      visaValidTo: null,
    })

    expect((await patch(patchVisa, { visaValidTo: "2025-05-01T12:00:00.000Z" })).status).toBe(400)
    expect(mocks.db.visaApplication.updateMany).not.toHaveBeenCalled()
    expect((await patch(patchVisa, { visaValidTo: "2027-05-01T12:00:00.000Z" })).status).toBe(200)
  })

  it("refuses to save when a colleague has changed the visa dates in between", async () => {
    mocks.db.visaApplication.updateMany.mockResolvedValueOnce({ count: 0 })

    expect((await patch(patchVisa, { visaValidTo: "2027-05-01T12:00:00.000Z" })).status).toBe(409)
    expect(mocks.emitEvent).not.toHaveBeenCalled()
  })

  it("saves a visa status next to wrong dates that were stored earlier", async () => {
    mocks.db.visaApplication.findFirst.mockResolvedValue({
      id: "visa-1",
      status: "SUBMITTED",
      visaValidFrom: new Date("2026-05-01T12:00:00.000Z"),
      visaValidTo: new Date("2025-05-01T12:00:00.000Z"),
    })

    expect((await patch(patchVisa, { status: "APPROVED" })).status).toBe(200)
  })

  it("rejects a blank deadline title", async () => {
    expect((await patch(patchDeadline, { title: "   " }, "?deadlineId=deadline-1")).status).toBe(400)
    expect(mocks.db.applicationDeadline.update).not.toHaveBeenCalled()
  })

  it("lets a moved deadline announce itself again", async () => {
    await patch(patchDeadline, { title: "Yangi nom", dueDate: "2026-05-01T00:00:00.000Z" }, "?deadlineId=deadline-1")
    await patch(patchDeadline, { dueDate: "2026-06-01T00:00:00.000Z" }, "?deadlineId=deadline-1")

    const updates = mocks.db.applicationDeadline.update.mock.calls.map(([args]: unknown[]) => (args as { data: object }).data)
    expect(updates[0]).not.toHaveProperty("reminderSent")
    expect(updates[1]).toHaveProperty("reminderSent", false)
  })
})
