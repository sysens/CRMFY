import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  dealFindFirst: vi.fn(),
  linkFindMany: vi.fn(),
  linkUpdateMany: vi.fn(),
  linkCreate: vi.fn(),
  sendWorkspaceEmail: vi.fn(),
  sendAutomationSms: vi.fn(),
}))

vi.mock("../server/db", () => ({
  prisma: {
    deal: { findFirst: mocks.dealFindFirst },
    crmPaymentLink: { findMany: mocks.linkFindMany, updateMany: mocks.linkUpdateMany, create: mocks.linkCreate },
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
  },
}))
vi.mock("../server/workspace-email", () => ({ sendWorkspaceEmail: mocks.sendWorkspaceEmail }))
vi.mock("../server/automations/sms", () => ({ sendAutomationSms: mocks.sendAutomationSms }))

import { deliverSignatureLink } from "../server/automations/document-runtime"
import { createPaymentLinkRecord } from "../server/automations/payment-runtime"
import { createPaymentLinkActionSchema, sendDocumentForSignatureActionSchema } from "../server/automations/schemas"
import type { DealContext } from "../server/automations/types"

const deal: DealContext = {
  id: "deal-1",
  workspaceId: "ws-1",
  stageId: "stage-1",
  pipelineId: "pipe-1",
  contactId: "contact-1",
  ownerId: "user-1",
  tags: [],
}

const dealDetails = {
  id: "deal-1",
  title: "Kurs",
  valueCents: 90000,
  currency: "USD",
  contact: { id: "contact-1", name: "Ali", phone: "+998901234567", email: "ali@example.com" },
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.dealFindFirst.mockResolvedValue(dealDetails)
})

describe("createPaymentLinkRecord", () => {
  const config = createPaymentLinkActionSchema.parse({ titleTemplate: "{{deal.title}} uchun to‘lov", amountCents: 0 })
  const existing = {
    id: "link-1",
    title: "Kurs uchun to‘lov",
    amountCents: 90000,
    currency: "USD",
    sourceType: "order",
    sourceId: null,
    status: "opened",
    publicUrl: "https://crmfy.test/api/public/payments/tok",
    expiresAt: null as Date | null,
    productsJson: [] as unknown[],
  }

  beforeEach(() => {
    mocks.linkUpdateMany.mockResolvedValue({ count: 1 })
    mocks.linkCreate.mockResolvedValue({ id: "link-2" })
  })

  it.each([
    ["the deal amount keeps the deal currency", { amountCents: 0, currency: "USD" }, { amountCents: 90000, currency: "UZS" }],
    ["a fixed amount without a currency uses the deal currency", { amountCents: 5000 }, { amountCents: 5000, currency: "UZS" }],
    ["a fixed amount keeps its own currency", { amountCents: 5000, currency: "eur" }, { amountCents: 5000, currency: "EUR" }],
  ])("%s", async (_name, input, expected) => {
    mocks.dealFindFirst.mockResolvedValue({ ...dealDetails, currency: "UZS" })
    mocks.linkFindMany.mockResolvedValue([])

    await createPaymentLinkRecord({
      workspaceId: "ws-1",
      deal,
      config: createPaymentLinkActionSchema.parse({ titleTemplate: "To‘lov", ...input }),
    })

    expect(mocks.linkCreate.mock.calls[0]?.[0].data).toMatchObject(expected)
  })

  it("fills the same tokens as the message robots in the payment text", async () => {
    mocks.linkFindMany.mockResolvedValue([])

    await createPaymentLinkRecord({
      workspaceId: "ws-1",
      deal: {
        ...deal,
        templateVars: { owner: { name: "Dilshod" }, deal: { stageName: "Shartnoma" }, var: { chegirma: 10 } },
      },
      config: createPaymentLinkActionSchema.parse({
        titleTemplate: "{{deal.title}} ({{deal.stage}}), {{contact.name}}: {{deal.value}}, {{var.chegirma}}% — {{owner.name}}",
        amountCents: 0,
      }),
    })

    expect(mocks.linkCreate.mock.calls[0]?.[0].data.title).toBe("Kurs (Shartnoma), Ali: 900 USD, 10% — Dilshod")
  })

  it("reuses a link that still matches the deal", async () => {
    mocks.linkFindMany.mockResolvedValue([existing])

    const result = await createPaymentLinkRecord({ workspaceId: "ws-1", deal, config })

    expect(result).toMatchObject({ reused: true, paymentLink: { id: "link-1" } })
    expect(mocks.linkCreate).not.toHaveBeenCalled()
  })

  it.each([
    ["the amount changed", { amountCents: 50000 }],
    ["the link expired", { expiresAt: new Date(Date.now() - 1000) }],
    ["the link has no public URL", { publicUrl: null }],
  ])("replaces the link when %s", async (_name, change) => {
    mocks.linkFindMany.mockResolvedValue([{ ...existing, ...change }])

    const result = await createPaymentLinkRecord({ workspaceId: "ws-1", deal, config })

    expect(result.reused).toBe(false)
    expect(result.publicUrl).toContain("/api/public/payments/")
    expect(mocks.linkUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ["link-1"] }, workspaceId: "ws-1" }),
        data: { status: "cancelled" },
      })
    )
    expect(mocks.linkCreate.mock.calls[0]?.[0].data).toMatchObject({ amountCents: 90000, currency: "USD" })
  })

  it("leaves other payments alone and keeps products added by the product robot", async () => {
    const product = { id: "product-1", name: "Kitob", priceCents: 1000, quantity: 1 }
    mocks.linkFindMany.mockResolvedValue([
      {
        ...existing,
        id: "store",
        title: "Kurs mahsulotlari",
        publicUrl: null,
        productsJson: [{ name: "Xizmat", amountCents: 50000 }, product],
      },
      { ...existing, id: "deposit", title: "Avans", amountCents: 10000 },
    ])

    await createPaymentLinkRecord({ workspaceId: "ws-1", deal, config })

    expect(mocks.linkUpdateMany.mock.calls[0]?.[0].where.id).toEqual({ in: [] })
    expect(mocks.linkCreate.mock.calls[0]?.[0].data.productsJson).toEqual([product])
  })

  it("does not charge again for products of a paid link", async () => {
    const product = { id: "product-1", name: "Kitob", priceCents: 1000, quantity: 1 }
    mocks.linkFindMany.mockResolvedValue([{ ...existing, status: "paid", productsJson: [product] }])

    await createPaymentLinkRecord({ workspaceId: "ws-1", deal, config })

    expect(mocks.linkCreate.mock.calls[0]?.[0].data.productsJson).toEqual([])
  })
})

describe("deliverSignatureLink", () => {
  const input = {
    workspaceId: "ws-1",
    documentId: "doc-1",
    config: sendDocumentForSignatureActionSchema.parse({ titleTemplate: "Shartnoma" }),
    deal,
    details: dealDetails,
    publicUrl: "https://crmfy.test/api/public/documents/tok",
  }

  it("falls back to the workspace SMS account when the email fails in auto mode", async () => {
    mocks.sendWorkspaceEmail.mockResolvedValue({ success: false, error: "smtp_down" })
    mocks.sendAutomationSms.mockResolvedValue({ success: true, to: "+998901234567", messageId: "sms-1" })

    await expect(deliverSignatureLink(input)).resolves.toEqual({ method: "sms", delivered: true })
    expect(mocks.sendAutomationSms).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: "ws-1", to: "+998901234567", body: expect.stringContaining(input.publicUrl) })
    )
  })

  it("reports both reasons when neither channel works", async () => {
    mocks.sendWorkspaceEmail.mockResolvedValue({ success: false, error: "smtp_down" })
    mocks.sendAutomationSms.mockResolvedValue({ success: false, to: "+998901234567", error: "sms_provider_not_configured" })

    await expect(deliverSignatureLink(input)).resolves.toMatchObject({
      method: "sms",
      delivered: false,
      reason: "email: smtp_down; sms: sms_provider_not_configured",
    })
  })

  it("does not send an SMS when only email was chosen", async () => {
    mocks.sendWorkspaceEmail.mockResolvedValue({ success: false, error: "smtp_down" })

    const result = await deliverSignatureLink({ ...input, config: { ...input.config, deliveryMethod: "email" } })

    expect(result).toMatchObject({ method: "email", delivered: false, reason: "smtp_down" })
    expect(mocks.sendAutomationSms).not.toHaveBeenCalled()
  })
})
