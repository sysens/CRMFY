import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AuthenticatedContext } from "@/lib/server/api-handler"

const { broadcastConversationUpdated, broadcastRealtime, emitEvent, emitLeadStatusChanged, invalidateConversationsCache, repository, tx } = vi.hoisted(() => ({
  broadcastConversationUpdated: vi.fn(),
  broadcastRealtime: vi.fn(),
  invalidateConversationsCache: vi.fn(),
  emitEvent: vi.fn(),
  emitLeadStatusChanged: vi.fn(),
  repository: {
    findConversationPermissionRecord: vi.fn(),
    findConversationContact: vi.fn(async (): Promise<unknown> => ({ id: "contact-1", name: "Ali" })),
    findStageByIdInPipeline: vi.fn(async () => ({ id: "stage-1", stageType: "normal", pipelineId: "pipe-1", pipeline: null })),
    runConversationTransaction: vi.fn(),
    findUniversityValidationRecord: vi.fn(async () => ({ id: "uni-1", isActive: true })),
    findProgramValidationRecord: vi.fn(async () => ({ id: "program-1", isActive: true })),
  },
  tx: {
    $executeRaw: vi.fn(),
    contact: {
      findUnique: vi.fn(async (): Promise<unknown> => ({
        id: "contact-1",
        name: "Ali",
        phone: "+998901234567",
        email: "ali@example.com",
        leadSourceId: "source-1",
      })),
      create: vi.fn(async () => ({ id: "contact-new", name: "Yangi" })),
      update: vi.fn(async ({ data }: { data: { name?: string } }) => ({ id: "contact-1", name: data.name, leadSourceId: "source-1" })),
    },
    contactIdentity: {
      findUnique: vi.fn(async () => ({ id: "identity-1", contactId: "contact-1", username: null })),
      update: vi.fn(),
    },
    lead: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    deal: { create: vi.fn() },
    task: { updateMany: vi.fn() },
    note: { updateMany: vi.fn() },
    conversation: { update: vi.fn() },
    timelineEvent: { create: vi.fn() },
    application: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({ id: "app-1" })) },
  },
}))

vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache }))
vi.mock("@/lib/server/cache", () => ({ bumpDashboardCacheVersion: vi.fn() }))
vi.mock("@/lib/server/db/cache", () => ({ invalidateEntityCache: vi.fn() }))
vi.mock("@/lib/server/events", () => ({ emitEvent, emitLeadStatusChanged, recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/services/deal/deal.service", () => ({ invalidateDealCaches: vi.fn() }))
vi.mock("@/lib/server/contacts", () => ({ findContactByIdentifiers: vi.fn() }))
vi.mock("@/lib/server/custom-fields", () => ({ assertRequiredCustomFields: vi.fn(), upsertCustomFieldValues: vi.fn() }))
vi.mock("@/lib/server/entity-preferences", () => ({
  getEntityPreferenceErrorMessage: vi.fn(),
  resolveEducationPreference: vi.fn(async () => ({ universityId: null, facultyId: null, programId: null })),
  resolveServiceTypeContext: vi.fn(async () => ({ id: "service-1", key: "general" })),
}))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn(async () => ({ id: "source-1", slug: "telegram" })) }))
vi.mock("@/lib/server/pipeline-scope", () => ({
  ensureStageScope: vi.fn(async () => ({ value: { id: "stage-1", pipelineId: "pipe-1" } })),
}))
vi.mock("@/lib/server/permissions", () => ({
  canAccessEntity: vi.fn(async () => true),
  hasResourceActionForAuth: vi.fn(async () => true),
}))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({
  getClosedLeadStatuses: vi.fn(async () => ({ converted: ["CONVERTED"], lost: ["JUNK"] })),
}))
vi.mock("@/lib/server/realtime", () => ({ broadcastConversationUpdated, broadcastRealtime }))
vi.mock("@/lib/server/services/conversation-access", () => ({ assertConversationAccess: vi.fn() }))
vi.mock("@/lib/server/services/conversation.repository", () => repository)
vi.mock("@/lib/server/services/org-structure", () => ({ orgStructureService: {} }))
vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceDefaultCurrency: vi.fn(async () => "UZS"),
}))
vi.mock("@/lib/server/workspace-settings", () => ({ isWorkspaceModuleEnabled: vi.fn(async () => false) }))

import { findContactByIdentifiers } from "@/lib/server/contacts"
import { invalidateEntityCache } from "@/lib/server/db/cache"
import { resolveEducationPreference } from "@/lib/server/entity-preferences"
import { recordTimelineEvent } from "@/lib/server/events"
import { canAccessEntity } from "@/lib/server/permissions"
import { conversationEntityService } from "@/lib/server/services/conversation-entity.service"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"

const auth = { user: { id: "user-1" }, workspace: { id: "ws-1" } } as unknown as AuthenticatedContext

describe("creating a lead or deal from a chat", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    repository.runConversationTransaction.mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx))
    repository.findConversationPermissionRecord.mockResolvedValue({
      id: "conv-1",
      externalChatId: "42",
      assignedUserId: "user-1",
      contactId: "contact-1",
      leadId: "lead-1",
      orgUnitId: "org-1",
      channelAccount: { userId: "user-1", provider: "telegram", members: [] },
    })
    tx.lead.create.mockResolvedValue({ id: "lead-2", title: "Lid", status: "NEW" })
    tx.lead.findFirst.mockResolvedValue(null)
    tx.deal.create.mockResolvedValue({
      id: "deal-1",
      title: "Bitim",
      pipelineId: "pipe-1",
      stageId: "stage-1",
      leadId: "lead-1",
      leadSourceId: "source-1",
    })
  })

  it("emits lead.created for a new lead", async () => {
    await conversationEntityService.createEntity(auth, "conv-1", { entityType: "lead", valueCents: 0, customFields: [] })

    expect(emitEvent).toHaveBeenCalledOnce()
    expect(emitEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "lead.created",
        entityId: "lead-2",
        payload: expect.objectContaining({ leadId: "lead-2", status: "NEW", conversationId: "conv-1", actorUserId: "user-1" }),
      })
    )
    expect(emitLeadStatusChanged).not.toHaveBeenCalled()
    expect(tx.lead.create.mock.calls[0][0].data).toMatchObject({ phone: "+998901234567", email: "ali@example.com" })
    expect(broadcastRealtime).toHaveBeenCalledWith("ws-1", expect.objectContaining({ type: "lead.created" }))
    expect(broadcastConversationUpdated).toHaveBeenCalledWith("ws-1", "conv-1", expect.objectContaining({ contactId: "contact-1" }))
  })

  it("refuses a second lead while the customer has an open one", async () => {
    tx.lead.findFirst.mockResolvedValue({ title: "Telegram: Ali" })

    await expect(
      conversationEntityService.createEntity(auth, "conv-1", { entityType: "lead", valueCents: 0, customFields: [] })
    ).rejects.toThrow('Bu mijozda ochiq lid bor: "Telegram: Ali"')

    expect(tx.lead.findFirst.mock.calls[0][0].where).toMatchObject({
      status: { notIn: ["CONVERTED", "JUNK"] },
      OR: [{ contactId: "contact-1" }, { id: "lead-1" }],
    })
    expect(tx.lead.create).not.toHaveBeenCalled()
  })

  it.each([
    ["renames the contact when the operator typed another name", true, 1],
    ["keeps the contact's name when the operator may not edit the contact", false, 0],
  ])("%s", async (_name, mayEdit, updates) => {
    vi.mocked(canAccessEntity).mockResolvedValueOnce(mayEdit)

    await conversationEntityService.createEntity(auth, "conv-1", {
      entityType: "lead",
      contactName: "Ali Valiyev",
      valueCents: 0,
      customFields: [],
    })

    expect(tx.contact.update).toHaveBeenCalledTimes(updates)
    if (updates) expect(tx.contact.update.mock.calls[0][0].data.name).toBe("Ali Valiyev")
    expect(recordTimelineEvent).toHaveBeenCalledTimes(updates)
    expect(invalidateEntityCache).toHaveBeenCalledWith("contacts", "ws-1")
  })

  describe("when the chat's contact is in the trash", () => {
    const inTrash = { ownerId: "user-1", phone: "+998901234567", email: "ali@example.com" }

    beforeEach(() => {
      repository.findConversationContact.mockResolvedValueOnce(null)
      repository.findConversationPermissionRecord.mockResolvedValue({
        id: "conv-1",
        externalChatId: "42",
        assignedUserId: "user-1",
        contactId: "contact-trashed",
        leadId: null,
        orgUnitId: "org-1",
        channelAccount: { userId: "user-1", provider: "telegram", members: [] },
        contact: inTrash,
      })
    })

    it("opens the lead on a new contact that keeps the phone and email", async () => {
      await conversationEntityService.createEntity(auth, "conv-1", { entityType: "lead", valueCents: 0, customFields: [] })

      expect(tx.contact.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ phone: "+998901234567", email: "ali@example.com" }),
      })
      expect(tx.lead.create.mock.calls[0][0].data.contactId).toBe("contact-new")
    })

    it("uses the live contact that has the same phone", async () => {
      vi.mocked(findContactByIdentifiers).mockResolvedValueOnce({ id: "contact-1", name: "Ali" } as never)

      await conversationEntityService.createEntity(auth, "conv-1", { entityType: "lead", valueCents: 0, customFields: [] })

      expect(findContactByIdentifiers).toHaveBeenCalledWith(
        expect.objectContaining({ phone: "+998901234567", email: "ali@example.com" })
      )
      expect(tx.contact.create).not.toHaveBeenCalled()
      expect(tx.lead.create.mock.calls[0][0].data.contactId).toBe("contact-1")
    })
  })

  it("returns the application it opened together with the lead", async () => {
    vi.mocked(isWorkspaceModuleEnabled).mockResolvedValueOnce(true)
    vi.mocked(resolveEducationPreference).mockResolvedValueOnce({ universityId: "uni-1", facultyId: null, programId: "program-1" })

    const result = await conversationEntityService.createEntity(auth, "conv-1", {
      entityType: "lead",
      valueCents: 0,
      customFields: [],
    })

    expect(tx.application.create).toHaveBeenCalledOnce()
    expect(result.createdApplicationId).toBe("app-1")
  })

  it("emits deal.created and the converted lead's status change, in the workspace currency", async () => {
    tx.lead.findFirst.mockResolvedValue({ id: "lead-1", status: "CONTACTED", ownerId: "owner-of-lead" })

    await conversationEntityService.createEntity(auth, "conv-1", {
      entityType: "deal",
      dealTitle: "Bitim",
      pipelineId: "pipe-1",
      stageId: "stage-1",
      valueCents: 100,
      customFields: [],
    })

    expect(invalidateConversationsCache).toHaveBeenCalledWith("ws-1")
    expect(tx.deal.create).toHaveBeenCalledWith({ data: expect.objectContaining({ currency: "UZS", valueCents: 100 }) })
    expect(emitEvent).toHaveBeenCalledOnce()
    expect(emitEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "deal.created",
        entityId: "deal-1",
        payload: expect.objectContaining({ dealId: "deal-1", pipelineId: "pipe-1", stageId: "stage-1", leadId: "lead-1" }),
      })
    )
    expect(emitLeadStatusChanged).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      leadId: "lead-1",
      fromStatus: "CONTACTED",
      toStatus: "CONVERTED",
      actorUserId: "user-1",
    })
    expect(tx.lead.update.mock.calls[0][0].data).toMatchObject({ status: "CONVERTED", ownerId: "owner-of-lead" })
    expect(tx.timelineEvent.create.mock.calls[0][0].data.payloadJson.source).toBe("telegram")
    expect(broadcastRealtime).toHaveBeenCalledWith("ws-1", expect.objectContaining({ type: "lead.updated" }))
    expect(broadcastConversationUpdated).toHaveBeenCalledWith("ws-1", "conv-1", { contactId: "contact-1", dealId: "deal-1" })
  })

  it("refuses to open a deal in a leads or documents pipeline", async () => {
    repository.findStageByIdInPipeline.mockResolvedValueOnce({
      id: "stage-1",
      stageType: "normal",
      pipelineId: "pipe-1",
      pipeline: { entityType: "leads" } as never,
    })

    await expect(
      conversationEntityService.createEntity(auth, "conv-1", {
        entityType: "deal",
        dealTitle: "Bitim",
        pipelineId: "pipe-1",
        stageId: "stage-1",
        valueCents: 100,
        customFields: [],
      })
    ).rejects.toThrow("Bitim faqat bitimlar voronkasida ochiladi")
    expect(tx.deal.create).not.toHaveBeenCalled()
  })
})
