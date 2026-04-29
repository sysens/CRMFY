import type { JsonValue as PrismaJsonValue } from "@prisma/client/runtime/library"
import { prisma } from "../db"
import { recordTimelineEvent } from "../events"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { AutomationContext } from "./types"
import type { GetProductItemInformationActionConfig } from "./schemas"

const TIMELINE_ENTITY_DEAL = "deal"

function toSharedJsonValue(value: PrismaJsonValue | null): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => toSharedJsonValue(item))
  }

  const output: JsonObject = {}
  for (const [key, nested] of Object.entries(value)) {
    output[key] = nested === undefined ? null : toSharedJsonValue(nested)
  }
  return output
}

function pickProductFields(source: JsonObject, fields: string[]): JsonObject {
  if (fields.length === 0) return source

  const picked: JsonObject = {}
  for (const field of fields) {
    picked[field] = source[field] ?? null
  }
  return picked
}

export async function handleGetProductItemInformationAction(
  config: GetProductItemInformationActionConfig,
  { ctx, deal }: AutomationContext
) {
  if (!config.writeToTimeline) return

  const details = await prisma.deal.findFirst({
    where: { id: deal.id, workspaceId: ctx.workspaceId },
    select: {
      id: true,
      title: true,
      valueCents: true,
      currency: true,
      serviceType: { select: { id: true, key: true, name: true } },
      university: { select: { id: true, name: true, city: true, country: true } },
      faculty: { select: { id: true, name: true } },
      program: { select: { id: true, name: true, degree: true, language: true, tuitionFee: true, currency: true } },
      crmPaymentLinks: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, productsJson: true, amountCents: true, currency: true, status: true },
      },
      crmPaymentResources: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, resourceType: true, sourceJson: true, amountCents: true, currency: true, status: true },
      },
    },
  })
  if (!details) return

  const latestPaymentLink = details.crmPaymentLinks[0] ?? null
  const latestResource = details.crmPaymentResources[0] ?? null
  const productInfo: JsonObject = {
    dealId: details.id,
    title: details.title,
    valueCents: details.valueCents,
    currency: details.currency,
    serviceType: details.serviceType
      ? { id: details.serviceType.id, key: details.serviceType.key, name: details.serviceType.name }
      : null,
    paymentLink: latestPaymentLink
      ? {
          id: latestPaymentLink.id,
          status: latestPaymentLink.status,
          amountCents: latestPaymentLink.amountCents,
          currency: latestPaymentLink.currency,
          products: config.includePaymentProducts ? toSharedJsonValue(latestPaymentLink.productsJson ?? null) : null,
        }
      : null,
    paymentResource: latestResource
      ? {
          id: latestResource.id,
          resourceType: latestResource.resourceType,
          status: latestResource.status,
          amountCents: latestResource.amountCents,
          currency: latestResource.currency,
          source: toSharedJsonValue(latestResource.sourceJson ?? null),
        }
      : null,
  }

  if (config.includeEducationContext) {
    productInfo.education = {
      university: details.university
        ? {
            id: details.university.id,
            name: details.university.name,
            city: details.university.city,
            country: details.university.country,
          }
        : null,
      faculty: details.faculty ? { id: details.faculty.id, name: details.faculty.name } : null,
      program: details.program
        ? {
            id: details.program.id,
            name: details.program.name,
            degree: details.program.degree,
            language: details.program.language,
            tuitionFee: details.program.tuitionFee,
            currency: details.program.currency,
          }
        : null,
    }
  }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.product_item_information_extracted",
    payload: {
      values: pickProductFields(productInfo, config.fields),
      via: "automation",
    },
  })
}
