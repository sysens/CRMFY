import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  createAuditLog: vi.fn(async () => null),
  createNote: vi.fn(async () => ({ id: "note-1", body: "Salom" })),
  leadService: { findById: vi.fn(), delete: vi.fn() },
  leadManagementService: { createLead: vi.fn(), updateLead: vi.fn(), deleteLead: vi.fn() },
  createEntity: vi.fn(),
  db: {
    application: { findFirst: vi.fn(), delete: vi.fn() },
    applicationDeadline: { findFirst: vi.fn(), delete: vi.fn() },
  },
}))

vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, context: unknown, params?: { id: string }) => Promise<Response>) =>
    (req: NextRequest, params?: { id: string }) =>
      handler(req, { user: { id: "user-1" }, member: { role: "admin" }, workspace: { id: "ws-1" }, db: mocks.db }, params),
}))
vi.mock("@/lib/server/audit-logger", () => ({
  AuditAction: { CREATE: "CREATE", UPDATE: "UPDATE", DELETE: "DELETE" },
  createAuditLog: mocks.createAuditLog,
}))
vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: vi.fn(async () => true),
  hasPermissionForAuth: vi.fn(async () => true),
  canAccessEntity: vi.fn(async () => true),
}))
vi.mock("@/lib/server/services/lead-access", () => ({ canAccessLead: vi.fn(async () => true) }))
vi.mock("@/lib/server/services/lead.service", () => ({ leadService: mocks.leadService }))
vi.mock("@/lib/server/services/lead-management.service", () => ({
  LEAD_CONVERSION_REQUIRED_ERROR: "conversion",
  leadManagementService: mocks.leadManagementService,
}))
vi.mock("@/lib/server/lead-stages", () => ({
  isValidLeadStage: vi.fn(async () => true),
  normalizeLeadStageId: (value: string) => value,
}))
vi.mock("@/lib/server/serialization", () => ({
  serializeEntityWithCustomFields: vi.fn(async (_type: string, _ws: string, load: () => Promise<unknown>) => load()),
  serializeEntitiesWithCustomFields: vi.fn(),
}))
vi.mock("@/lib/server/mention-notifications", () => ({ createMentionNotifications: vi.fn() }))
vi.mock("@/lib/server/status-events", () => ({ emitStatusChanged: vi.fn() }))
vi.mock("@/lib/server/events", () => ({ recordTimelineEvent: vi.fn(), emitEvent: vi.fn() }))
vi.mock("@/lib/server/services/note/note.repository", () => ({ createNote: mocks.createNote }))
vi.mock("@/lib/server/services/conversation-entity.service", () => ({
  conversationEntityService: { createEntity: mocks.createEntity },
}))

import { POST as createLead } from "@/app/api/leads/route"
import { DELETE as deleteLead, PATCH as updateLead } from "@/app/api/leads/[id]/route"
import { DELETE as deleteApplication } from "@/app/api/applications/[id]/route"
import { DELETE as deleteDeadline } from "@/app/api/applications/[id]/deadlines/route"
import { POST as createFromChat } from "@/app/api/inbox/conversations/[id]/create-lead/route"
import { noteService } from "@/lib/server/services/note/note.service"

type Handler = (req: NextRequest, params?: { id: string }) => Promise<Response>

const call = (handler: unknown, method: string, id: string, body?: unknown, query = "") =>
  (handler as Handler)(
    new NextRequest(`http://localhost/api/x${query}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }),
    { id }
  )

describe("audit trail", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.leadService.findById.mockResolvedValue({ id: "lead-1", title: "Ali", name: "Ali" })
    mocks.leadManagementService.createLead.mockResolvedValue({ id: "lead-1" })
    mocks.leadManagementService.updateLead.mockResolvedValue({ id: "lead-1" })
    mocks.db.application.findFirst.mockResolvedValue({ id: "app-1", status: "PREPARING" })
  })

  it("records who created, changed and deleted a lead", async () => {
    await call(createLead, "POST", "", { name: "Ali" })
    await call(updateLead, "PATCH", "lead-1", { status: "stage-2" })
    await call(deleteLead, "DELETE", "lead-1")

    expect(mocks.createAuditLog.mock.calls.map(([entry]: unknown[]) => entry)).toEqual(
      (["CREATE", "UPDATE", "DELETE"] as const).map((action) =>
        expect.objectContaining({ action, entityType: "lead", entityId: "lead-1", userId: "user-1", workspaceId: "ws-1" })
      )
    )
  })

  it("records a new note with its author", async () => {
    await noteService.create({ workspaceId: "ws-1", authorId: "user-1", body: "Salom", leadId: "lead-1" })

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CREATE", entityType: "note", entityId: "note-1", userId: "user-1" })
    )
  })

  it("records a deleted application", async () => {
    await call(deleteApplication, "DELETE", "app-1")

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "DELETE", entityType: "application", entityId: "app-1" })
    )
  })

  it("records the lead and the application that are created from a chat", async () => {
    mocks.createEntity.mockResolvedValue({
      contact: { id: "contact-1", name: "Ali" },
      lead: { id: "lead-2", title: "Ali" },
      deal: null,
      createdApplicationId: "app-2",
    })

    await call(createFromChat, "POST", "conv-1", { entityType: "lead", universityId: "uni-1", programId: "program-1" })

    for (const [entityType, entityId] of [["lead", "lead-2"], ["application", "app-2"]]) {
      expect(mocks.createAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({ action: "CREATE", entityType, entityId, userId: "user-1", workspaceId: "ws-1" })
      )
    }
  })

  it("does not delete or record a deadline of another application", async () => {
    mocks.db.applicationDeadline.findFirst.mockResolvedValue(null)

    const response = await call(deleteDeadline, "DELETE", "app-1", undefined, "?deadlineId=deadline-9")

    expect(response.status).toBe(404)
    expect(mocks.db.applicationDeadline.delete).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })
})
