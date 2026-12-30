import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  prisma: {
    $transaction: vi.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
    task: { updateMany: vi.fn() },
    note: { updateMany: vi.fn() },
    deal: { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    lead: { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    contact: { findFirst: vi.fn(), updateMany: vi.fn() },
    stage: { findFirst: vi.fn() },
    workspaceMember: { findMany: vi.fn() },
    crmPaymentLink: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(), create: vi.fn() },
    crmEntityDetails: { upsert: vi.fn() },
  },
  emitEvent: vi.fn(),
  recordTimelineEvent: vi.fn(),
  broadcastRealtime: vi.fn(),
}))

vi.mock("../server/db", () => ({ prisma: mocks.prisma }))
vi.mock("../server/cache", () => ({ bumpDashboardCacheVersion: vi.fn() }))
vi.mock("../server/events", () => ({ emitEvent: mocks.emitEvent, recordTimelineEvent: mocks.recordTimelineEvent }))
vi.mock("../server/realtime", () => ({ broadcastRealtime: mocks.broadcastRealtime }))
vi.mock("../server/services/deal/deal.service", () => ({ invalidateDealCaches: vi.fn() }))
vi.mock("../server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceDefaultCurrency: vi.fn(async () => "UZS"),
}))

import {
  handleCreateCrmItemAction,
  handleCreateQrCodeAction,
  handleDeleteGenericCrmItemAction,
} from "../server/automations/other-crm-actions"
import { handleAddProductItemAction, handleDeleteProductItemsAction } from "../server/automations/product-item-actions"
import { handleCopyDealAction } from "../server/automations/recurring-sales-actions"
import {
  addProductItemActionSchema,
  copyDealActionSchema,
  createCrmItemActionSchema,
  createQrCodeActionSchema,
  deleteGenericCrmItemActionSchema,
  deleteProductItemsActionSchema,
} from "../server/automations/schemas"
import type { AutomationContext } from "../server/automations/types"

const context: AutomationContext = {
  ctx: {
    workspaceId: "ws-1",
    dealId: "deal-1",
    stageId: "won",
    event: { name: "deal.stage_changed", workspaceId: "ws-1", entityType: "deal", entityId: "deal-1", payload: {} },
  },
  rule: {
    id: "rule-1",
    workspaceId: "ws-1",
    pipelineId: "pipe-1",
    stageId: "won",
    triggerType: "stage_entry",
    triggerConfigJson: { stageId: "won" },
    kind: "rule",
    conditionJson: null,
    runTimingJson: null,
    enabled: true,
  },
  deal: {
    id: "deal-1",
    workspaceId: "ws-1",
    stageId: "won",
    pipelineId: "pipe-1",
    contactId: "contact-1",
    ownerId: "user-1",
  },
}

const wonDeal = {
  id: "deal-1",
  workspaceId: "ws-1",
  branchId: "branch-1",
  orgUnitId: "org-1",
  pipelineId: "pipe-1",
  stageId: "won",
  contactId: "contact-1",
  ownerId: "user-1",
  leadId: "lead-1",
  title: "Kurs",
  valueCents: 90000,
  currency: "USD",
  status: "won",
  priority: "high",
  tags: ["vip"],
}

const stage = (over: Record<string, unknown> = {}) => ({
  id: "stage-new",
  name: "Yangi",
  stageType: "normal",
  pipelineId: "pipe-2",
  pipeline: { orgUnitId: "org-2" },
  ...over,
})
const timelineTypes = () => mocks.recordTimelineEvent.mock.calls.map(([event]) => event.type)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.prisma.deal.findFirst.mockResolvedValue(wonDeal)
  mocks.prisma.deal.create.mockImplementation(async ({ data }) => ({ ...data, id: "deal-2" }))
  mocks.prisma.lead.create.mockImplementation(async ({ data }) => ({ ...data, id: "lead-2" }))
  mocks.prisma.stage.findFirst.mockResolvedValue(stage())
  mocks.prisma.workspaceMember.findMany.mockResolvedValue([])
})

describe("yangi bitim yaratadigan robotlar", () => {
  it.each([
    [
      "nusxa",
      () => handleCopyDealAction(copyDealActionSchema.parse({ targetStageId: "stage-new", copyPaymentProducts: false }), context),
    ],
    [
      "yangi element",
      () =>
        handleCreateCrmItemAction(
          createCrmItemActionSchema.parse({ entityType: "deal", titleTemplate: "Yangi", targetStageId: "stage-new", ownerId: "gone" }),
          context
        ),
    ],
  ])("%s: voronka va holat tanlangan bosqichdan olinadi", async (_name, create) => {
    await create()

    expect(mocks.prisma.deal.create.mock.calls[0]?.[0].data).toMatchObject({
      pipelineId: "pipe-2",
      stageId: "stage-new",
      orgUnitId: "org-2",
      status: "open",
      closedAt: null,
      ownerId: "user-1",
    })
    expect(mocks.emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "deal.created", entityId: "deal-2" }))
  })

  it("tanlangan bosqich topilmasa, bitim yaratmaydi", async () => {
    mocks.prisma.stage.findFirst.mockResolvedValue(null)

    await expect(
      handleCopyDealAction(copyDealActionSchema.parse({ targetStageId: "deleted" }), context)
    ).rejects.toThrow("target_stage_not_found")
    // O'chirilgan voronkaning bosqichlari o'chirilmaydi, lekin undagi bitim hech qaysi doskada ko'rinmaydi
    expect(mocks.prisma.stage.findFirst.mock.calls[0]?.[0].where).toMatchObject({
      deletedAt: null,
      pipeline: { deletedAt: null },
    })
    expect(mocks.prisma.deal.create).not.toHaveBeenCalled()
  })

  it("yaratilgan lid robotlarga va ochiq doskalarga e'lon qilinadi", async () => {
    await handleCreateCrmItemAction(createCrmItemActionSchema.parse({ entityType: "lead", titleTemplate: "Takror" }), context)

    expect(mocks.emitEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "lead.created",
        entityId: "lead-2",
        payload: expect.objectContaining({ leadId: "lead-2", status: "NEW", ruleId: "rule-1" }),
      })
    )
    expect(mocks.broadcastRealtime).toHaveBeenCalledWith("ws-1", expect.objectContaining({ type: "lead.created" }))
  })
})

describe("CRM elementini o'chirish roboti", () => {
  const remove = (entityType: "deal" | "lead" | "contact", entityId?: string) =>
    handleDeleteGenericCrmItemAction(deleteGenericCrmItemActionSchema.parse({ entityType, entityId }), context)

  it("ID kiritilmasa, bitimning ID'sini emas, bitim yaratilgan lidni oladi", async () => {
    mocks.prisma.lead.updateMany.mockResolvedValue({ count: 1 })

    await remove("lead")

    expect(mocks.prisma.lead.updateMany.mock.calls[0]?.[0].where).toEqual({ id: "lead-1", workspaceId: "ws-1", deletedAt: null })
    expect(timelineTypes()).toEqual(["automation.crm_item_deleted"])
  })

  it("bitim bilan birga uning vazifa va izohlari ham savatchaga tushadi", async () => {
    mocks.prisma.deal.updateMany.mockResolvedValue({ count: 1 })

    await remove("deal", "deal-9")

    const { where, data } = mocks.prisma.deal.updateMany.mock.calls[0][0]
    expect(where).toEqual({ id: "deal-9", workspaceId: "ws-1", deletedAt: null })
    const related = { where: { dealId: "deal-9", workspaceId: "ws-1", deletedAt: null }, data }
    expect(mocks.prisma.task.updateMany).toHaveBeenCalledWith(related)
    expect(mocks.prisma.note.updateMany).toHaveBeenCalledWith(related)
    expect(timelineTypes()).toEqual(["automation.crm_item_deleted"])
  })

  it("element topilmasa, tarixda o'chirildi deb yozmaydi", async () => {
    mocks.prisma.contact.updateMany.mockResolvedValue({ count: 0 })

    await remove("contact", "missing")

    expect(timelineTypes()).toEqual(["automation.crm_item_missing"])
  })
})

it("QR kod roboti tarixga ochiladigan rasm havolasini yozadi", async () => {
  mocks.prisma.crmEntityDetails.upsert.mockResolvedValue({ id: "row-1" })

  await handleCreateQrCodeAction(createQrCodeActionSchema.parse({ labelTemplate: "Kirish", purpose: "checkin" }), context)

  expect(mocks.recordTimelineEvent.mock.calls[0]?.[0].payload.publicUrl).toMatch(/\/api\/public\/qr\/row-1\?image=1$/)
})

describe("mahsulot robotlari", () => {
  const link = {
    id: "link-1",
    amountCents: 560000,
    productsJson: [
      { name: "Kurs", amountCents: 500000 },
      { id: "p-2", name: "Kitob", priceCents: 10000, quantity: 1 },
    ],
  }
  const openLinks = { status: { in: ["created", "opened"] } }

  it("mahsulot qo'shilganda oldingi mahsulotlar va havolaning qolgan summasi saqlanadi", async () => {
    mocks.prisma.crmPaymentLink.findFirst.mockResolvedValue(link)

    await handleAddProductItemAction(addProductItemActionSchema.parse({ name: "Daftar", priceCents: 2000, quantity: 2 }), context)

    expect(mocks.prisma.crmPaymentLink.findFirst.mock.calls[0]?.[0].where).toMatchObject(openLinks)
    const { data } = mocks.prisma.crmPaymentLink.update.mock.calls[0]?.[0]
    expect(data.amountCents).toBe(564000)
    expect(data.productsJson.map((product: { totalCents: number }) => product.totalCents)).toEqual([500000, 10000, 4000])
  })

  it("mahsulotlar o'chirilganda faqat to'lanmagan havolalar o'zgaradi", async () => {
    mocks.prisma.crmPaymentLink.findMany.mockResolvedValue([link])

    await handleDeleteProductItemsAction(deleteProductItemsActionSchema.parse({ scope: "all" }), context)

    expect(mocks.prisma.crmPaymentLink.findMany.mock.calls[0]?.[0].where).toMatchObject(openLinks)
    expect(mocks.prisma.crmPaymentLink.update).toHaveBeenCalledTimes(1)
    expect(mocks.prisma.crmPaymentLink.update).toHaveBeenCalledWith({
      where: { id: "link-1", ...openLinks },
      data: { productsJson: [], amountCents: 50000 },
    })
  })
})
