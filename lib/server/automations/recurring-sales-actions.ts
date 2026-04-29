import { prisma } from "../db"
import { emitEvent, recordTimelineEvent } from "../events"
import { TIMELINE_ENTITY_DEAL, toPrismaJson } from "./crm-action-utils"
import { renderAutomationTemplate } from "./templates"
import type { CopyDealActionConfig, CreateRepeatLeadActionConfig } from "./schemas"
import type { AutomationContext } from "./types"
import type { JsonValue } from "@/lib/shared/json"

type CopyableDeal = {
  id: string
  workspaceId: string
  branchId: string | null
  orgUnitId: string | null
  pipelineId: string
  stageId: string
  contactId: string | null
  ownerId: string | null
  serviceTypeId: string | null
  universityId: string | null
  facultyId: string | null
  programId: string | null
  leadId: string | null
  title: string | null
  valueCents: number
  currency: string
  status: string
  priority: string
  leadSource: string | null
  leadSourceId: string | null
  tags: string[]
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  utmTerm: string | null
  utmContent: string | null
}

async function findDealForCopy(workspaceId: string, dealId: string): Promise<CopyableDeal | null> {
  return prisma.deal.findFirst({
    where: { id: dealId, workspaceId, deletedAt: null },
    select: {
      id: true,
      workspaceId: true,
      branchId: true,
      orgUnitId: true,
      pipelineId: true,
      stageId: true,
      contactId: true,
      ownerId: true,
      serviceTypeId: true,
      universityId: true,
      facultyId: true,
      programId: true,
      leadId: true,
      title: true,
      valueCents: true,
      currency: true,
      status: true,
      priority: true,
      leadSource: true,
      leadSourceId: true,
      tags: true,
      utmSource: true,
      utmMedium: true,
      utmCampaign: true,
      utmTerm: true,
      utmContent: true,
    },
  })
}

async function hasRepeatSalesException(workspaceId: string, contactId: string | null): Promise<boolean> {
  if (!contactId) return false
  const exception = await prisma.crmEntityDetails.findUnique({
    where: {
      workspaceId_entityType_entityId_detailsType: {
        workspaceId,
        entityType: "contact",
        entityId: contactId,
        detailsType: "repeat_sales_exception",
      },
    },
    select: { id: true },
  })
  return Boolean(exception)
}

export async function handleCreateRepeatLeadAction(
  config: CreateRepeatLeadActionConfig,
  { ctx, deal }: AutomationContext
) {
  const sourceDeal = await findDealForCopy(ctx.workspaceId, deal.id)
  if (!sourceDeal) return
  if (config.skipIfCustomerException && await hasRepeatSalesException(ctx.workspaceId, sourceDeal.contactId)) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_DEAL,
      entityId: deal.id,
      type: "automation.repeat_lead_skipped",
      payload: { reason: "customer_in_exceptions", contactId: sourceDeal.contactId, via: "automation" },
    })
    return
  }

  const contact = sourceDeal.contactId
    ? await prisma.contact.findFirst({
        where: { id: sourceDeal.contactId, workspaceId: ctx.workspaceId },
        select: { name: true, phone: true, email: true },
      })
    : null

  const lead = await prisma.lead.create({
    data: {
      workspaceId: ctx.workspaceId,
      orgUnitId: sourceDeal.orgUnitId,
      ownerId: config.ownerId ?? sourceDeal.ownerId,
      contactId: config.copyContact ? sourceDeal.contactId : null,
      serviceTypeId: config.copyEducationFields ? sourceDeal.serviceTypeId : null,
      universityId: config.copyEducationFields ? sourceDeal.universityId : null,
      facultyId: config.copyEducationFields ? sourceDeal.facultyId : null,
      programId: config.copyEducationFields ? sourceDeal.programId : null,
      title: config.titleTemplate
        ? renderAutomationTemplate(config.titleTemplate, deal)
        : `Takroriy lid: ${sourceDeal.title ?? contact?.name ?? sourceDeal.id}`,
      name: contact?.name ?? sourceDeal.title ?? null,
      phone: contact?.phone ?? null,
      email: contact?.email ?? null,
      status: config.status,
      leadSourceId: sourceDeal.leadSourceId,
      utmSource: sourceDeal.utmSource,
      utmMedium: sourceDeal.utmMedium,
      utmCampaign: sourceDeal.utmCampaign,
      utmTerm: sourceDeal.utmTerm,
      utmContent: sourceDeal.utmContent,
    },
    select: { id: true },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.repeat_lead_created",
    payload: { leadId: lead.id, sourceDealId: deal.id, via: "automation" },
  })
}

async function resolveCopyTarget(input: {
  workspaceId: string
  sourceDeal: CopyableDeal
  targetPipelineId?: string
  targetStageId?: string
}): Promise<{ pipelineId: string; stageId: string } | null> {
  if (input.targetStageId) {
    const stage = await prisma.stage.findFirst({
      where: { id: input.targetStageId, workspaceId: input.workspaceId, deletedAt: null },
      select: { id: true, pipelineId: true },
    })
    return stage ? { pipelineId: stage.pipelineId, stageId: stage.id } : null
  }

  if (input.targetPipelineId) {
    const stage = await prisma.stage.findFirst({
      where: { workspaceId: input.workspaceId, pipelineId: input.targetPipelineId, deletedAt: null },
      orderBy: { order: "asc" },
      select: { id: true, pipelineId: true },
    })
    return stage ? { pipelineId: stage.pipelineId, stageId: stage.id } : null
  }

  return { pipelineId: input.sourceDeal.pipelineId, stageId: input.sourceDeal.stageId }
}

async function copyLatestPaymentProducts(input: {
  workspaceId: string
  sourceDeal: CopyableDeal
  targetDealId: string
}) {
  const latestLink = await prisma.crmPaymentLink.findFirst({
    where: { workspaceId: input.workspaceId, dealId: input.sourceDeal.id },
    orderBy: { createdAt: "desc" },
  })
  if (!latestLink?.productsJson) return

  await prisma.crmPaymentLink.create({
    data: {
      workspaceId: input.workspaceId,
      dealId: input.targetDealId,
      contactId: input.sourceDeal.contactId,
      title: `${latestLink.title} nusxa`,
      description: latestLink.description,
      amountCents: latestLink.amountCents,
      currency: latestLink.currency,
      sourceType: latestLink.sourceType,
      sourceId: input.targetDealId,
      productsJson: toPrismaJson(latestLink.productsJson as Exclude<JsonValue, null>),
      metadataJson: toPrismaJson({
        copiedFromPaymentLinkId: latestLink.id,
        copiedFromDealId: input.sourceDeal.id,
        via: "automation",
      }),
      createdByUserId: input.sourceDeal.ownerId,
    },
  })
}

export async function handleCopyDealAction(config: CopyDealActionConfig, { ctx, deal }: AutomationContext) {
  const sourceDeal = await findDealForCopy(ctx.workspaceId, deal.id)
  if (!sourceDeal) return

  const target = await resolveCopyTarget({
    workspaceId: ctx.workspaceId,
    sourceDeal,
    targetPipelineId: config.targetPipelineId,
    targetStageId: config.targetStageId,
  })
  if (!target) return

  const copied = await prisma.deal.create({
    data: {
      workspaceId: ctx.workspaceId,
      branchId: sourceDeal.branchId,
      orgUnitId: sourceDeal.orgUnitId,
      pipelineId: target.pipelineId,
      stageId: target.stageId,
      contactId: config.copyContact ? sourceDeal.contactId : null,
      ownerId: config.ownerId ?? sourceDeal.ownerId,
      serviceTypeId: config.copyEducationFields ? sourceDeal.serviceTypeId : null,
      universityId: config.copyEducationFields ? sourceDeal.universityId : null,
      facultyId: config.copyEducationFields ? sourceDeal.facultyId : null,
      programId: config.copyEducationFields ? sourceDeal.programId : null,
      leadId: sourceDeal.leadId,
      title: config.titleTemplate
        ? renderAutomationTemplate(config.titleTemplate, deal)
        : `${sourceDeal.title ?? "Bitim"} nusxa`,
      valueCents: sourceDeal.valueCents,
      currency: sourceDeal.currency,
      status: sourceDeal.status,
      priority: sourceDeal.priority,
      leadSource: sourceDeal.leadSource,
      leadSourceId: sourceDeal.leadSourceId,
      tags: config.copyTags ? sourceDeal.tags : [],
      utmSource: config.copyUtm ? sourceDeal.utmSource : null,
      utmMedium: config.copyUtm ? sourceDeal.utmMedium : null,
      utmCampaign: config.copyUtm ? sourceDeal.utmCampaign : null,
      utmTerm: config.copyUtm ? sourceDeal.utmTerm : null,
      utmContent: config.copyUtm ? sourceDeal.utmContent : null,
    },
    select: { id: true, stageId: true, pipelineId: true },
  })

  if (config.copyPaymentProducts) {
    await copyLatestPaymentProducts({ workspaceId: ctx.workspaceId, sourceDeal, targetDealId: copied.id })
  }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.deal_copied",
    payload: { copiedDealId: copied.id, toStageId: copied.stageId, toPipelineId: copied.pipelineId, via: "automation" },
  })

  await emitEvent({
    name: "deal.created",
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: copied.id,
    payload: { copiedFromDealId: deal.id, stageId: copied.stageId, pipelineId: copied.pipelineId, via: "automation" },
  })
}
