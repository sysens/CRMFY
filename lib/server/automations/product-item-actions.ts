import { prisma } from "../db"
import { recordTimelineEvent } from "../events"
import { TIMELINE_ENTITY_DEAL, toPrismaJson } from "./crm-action-utils"
import type {
  AddProductItemActionConfig,
  CopyOrMoveProductItemsActionConfig,
  DeleteProductItemsActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"
import type { JsonObject, JsonValue } from "@/lib/shared/json"

type ProductItem = JsonObject & {
  id: string
  productId: string | null
  name: string
  priceCents: number
  quantity: number
  discountPercent: number
  totalCents: number
}

type PaymentProductLink = {
  id: string
  productsJson: JsonValue | null
  amountCents: number
}

function isJsonObject(value: JsonValue): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function numberFromJson(value: JsonValue | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function stringFromJson(value: JsonValue | undefined, fallback = ""): string {
  return typeof value === "string" ? value : fallback
}

function normalizeProducts(value: JsonValue | null): ProductItem[] {
  if (!Array.isArray(value)) return []
  return value.filter(isJsonObject).map((item, index) => {
    const priceCents = Math.max(0, Math.trunc(numberFromJson(item.priceCents, 0)))
    const quantity = Math.max(0, numberFromJson(item.quantity, 1))
    const discountPercent = Math.min(100, Math.max(0, numberFromJson(item.discountPercent, 0)))
    const totalCents = Math.round(priceCents * quantity * (1 - discountPercent / 100))
    return {
      ...item,
      id: stringFromJson(item.id, `product-${index + 1}`),
      productId: typeof item.productId === "string" ? item.productId : null,
      name: stringFromJson(item.name, stringFromJson(item.productName, "Mahsulot")),
      priceCents,
      quantity,
      discountPercent,
      totalCents,
    }
  })
}

function calculateAmountCents(products: ProductItem[]): number {
  return products.reduce((sum, product) => sum + product.totalCents, 0)
}

async function findLatestProductLink(workspaceId: string, dealId: string): Promise<PaymentProductLink | null> {
  return prisma.crmPaymentLink.findFirst({
    where: { workspaceId, dealId },
    orderBy: { createdAt: "desc" },
    select: { id: true, productsJson: true, amountCents: true },
  }) as Promise<PaymentProductLink | null>
}

async function createProductLink(workspaceId: string, dealId: string, ownerId: string | null): Promise<PaymentProductLink> {
  const deal = await prisma.deal.findFirst({
    where: { id: dealId, workspaceId, deletedAt: null },
    select: { contactId: true, title: true, currency: true },
  })

  const link = await prisma.crmPaymentLink.create({
    data: {
      workspaceId,
      dealId,
      contactId: deal?.contactId ?? null,
      title: `${deal?.title ?? "Bitim"} mahsulotlari`,
      amountCents: 0,
      currency: deal?.currency ?? "USD",
      sourceType: "order",
      sourceId: dealId,
      productsJson: toPrismaJson([]),
      metadataJson: toPrismaJson({ createdBy: "automation_product_items" }),
      createdByUserId: ownerId,
    },
    select: { id: true, productsJson: true, amountCents: true },
  })

  return link as PaymentProductLink
}

async function getOrCreateProductLink(input: {
  workspaceId: string
  dealId: string
  ownerId: string | null
  createIfMissing: boolean
}): Promise<PaymentProductLink | null> {
  const link = await findLatestProductLink(input.workspaceId, input.dealId)
  if (link || !input.createIfMissing) return link
  return createProductLink(input.workspaceId, input.dealId, input.ownerId)
}

export async function handleAddProductItemAction(config: AddProductItemActionConfig, { ctx, deal }: AutomationContext) {
  const link = await getOrCreateProductLink({
    workspaceId: ctx.workspaceId,
    dealId: deal.id,
    ownerId: deal.ownerId,
    createIfMissing: true,
  })
  if (!link) return

  const totalCents = Math.round(config.priceCents * config.quantity * (1 - config.discountPercent / 100))
  const product: ProductItem = {
    id: `product-${Date.now()}`,
    productId: config.productId ?? null,
    name: config.name,
    priceCents: config.priceCents,
    quantity: config.quantity,
    discountPercent: config.discountPercent,
    totalCents,
    source: "automation",
  }
  const products = [...normalizeProducts(link.productsJson), product]

  await prisma.crmPaymentLink.update({
    where: { id: link.id },
    data: {
      productsJson: toPrismaJson(products),
      amountCents: calculateAmountCents(products),
    },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.product_item_added",
    payload: { paymentLinkId: link.id, productName: product.name, totalCents, via: "automation" },
  })
}

function readPayloadDealId(context: AutomationContext, key: string): string | null {
  const value = context.ctx.event.payload?.[key]
  return typeof value === "string" && value.length > 0 ? value : null
}

export async function handleCopyOrMoveProductItemsAction(
  config: CopyOrMoveProductItemsActionConfig,
  context: AutomationContext
) {
  const { ctx, deal } = context
  const sourceDealId = config.sourceDealId ?? deal.id
  const targetDealId = config.targetDealId ?? readPayloadDealId(context, "copiedDealId")
  if (!targetDealId || targetDealId === sourceDealId) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_DEAL,
      entityId: deal.id,
      type: "automation.product_items_skipped",
      payload: { reason: "target_deal_required", via: "automation" },
    })
    return
  }

  const sourceLink = await findLatestProductLink(ctx.workspaceId, sourceDealId)
  const sourceProducts = normalizeProducts(sourceLink?.productsJson ?? null)
  if (!sourceLink || sourceProducts.length === 0) return

  const targetLink = await getOrCreateProductLink({
    workspaceId: ctx.workspaceId,
    dealId: targetDealId,
    ownerId: deal.ownerId,
    createIfMissing: config.createPaymentLinkIfMissing,
  })
  if (!targetLink) return

  const targetProducts = normalizeProducts(targetLink.productsJson)
  const copiedProducts = sourceProducts.map((product) => ({
    ...product,
    id: `product-${Date.now()}-${product.id}`,
    copiedFromDealId: sourceDealId,
  }))
  const nextTargetProducts = [...targetProducts, ...copiedProducts]

  await prisma.crmPaymentLink.update({
    where: { id: targetLink.id },
    data: {
      productsJson: toPrismaJson(nextTargetProducts),
      amountCents: calculateAmountCents(nextTargetProducts),
    },
  })

  if (config.mode === "move") {
    await prisma.crmPaymentLink.update({
      where: { id: sourceLink.id },
      data: {
        productsJson: toPrismaJson([]),
        amountCents: 0,
      },
    })
  }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.product_items_copied",
    payload: {
      mode: config.mode,
      sourceDealId,
      targetDealId,
      count: copiedProducts.length,
      via: "automation",
    },
  })
}

export async function handleDeleteProductItemsAction(config: DeleteProductItemsActionConfig, { ctx, deal }: AutomationContext) {
  const links = config.scope === "all"
    ? await prisma.crmPaymentLink.findMany({
        where: { workspaceId: ctx.workspaceId, dealId: deal.id },
        select: { id: true },
      })
    : await prisma.crmPaymentLink.findMany({
        where: { workspaceId: ctx.workspaceId, dealId: deal.id },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true },
      })

  for (const link of links) {
    await prisma.crmPaymentLink.update({
      where: { id: link.id },
      data: {
        productsJson: toPrismaJson([]),
        amountCents: 0,
      },
    })
  }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.product_items_deleted",
    payload: { scope: config.scope, paymentLinkIds: links.map((link) => link.id), via: "automation" },
  })
}
