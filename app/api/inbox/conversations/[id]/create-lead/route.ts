import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { findContactByIdentifiers, type ContactIdentityInput } from "@/lib/server/contacts"
import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { isAgent } from "@/lib/server/tenant"

type RouteParams = { params: Promise<{ id: string }> }

const leadStatusSchema = z.enum(['NEW', 'CONTACTED', 'QUALIFIED', 'JUNK'])

const createLeadSchema = z.object({
  contactName: z.string().min(1).optional(),
  dealTitle: z.string().min(1).optional(),
  entityType: z.enum(['lead', 'deal']).default('deal'),
  leadStatus: leadStatusSchema.optional(),
  pipelineId: z.string().optional(),
  stageId: z.string().optional(),
  valueCents: z.number().int().min(0).default(0),
})

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const parsed = createLeadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { contactName, dealTitle, entityType, leadStatus, pipelineId, stageId, valueCents } = parsed.data
  const workspaceId = auth.workspace.id

  // Validate required fields based on entity type
  if (entityType === 'deal' && (!dealTitle || !pipelineId || !stageId)) {
    return NextResponse.json({ error: "dealTitle, pipelineId, and stageId are required for deal creation" }, { status: 400 })
  }

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    select: {
      id: true,
      externalChatId: true,
      contactId: true,
      dealId: true,
      assignedUserId: true,
      channelAccount: { select: { provider: true } },
    },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
  }
  if (isAgent(auth) && conversation.assignedUserId !== auth.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  // Validate stage only for deal creation
  let stage = null
  if (entityType === 'deal' && pipelineId && stageId) {
    stage = await prisma.stage.findFirst({
      where: { id: stageId, pipelineId, workspaceId },
    })

    if (!stage) {
      return NextResponse.json({ error: "Stage not found" }, { status: 404 })
    }
  }

  const providerName = conversation.channelAccount.provider.charAt(0).toUpperCase() + conversation.channelAccount.provider.slice(1).toLowerCase()
  const leadSource = await ensureLeadSource(workspaceId, conversation.channelAccount.provider.toLowerCase(), providerName)
  const identity: ContactIdentityInput = {
    provider: conversation.channelAccount.provider,
    externalId: conversation.externalChatId,
  }

  const result = await prisma.$transaction(async (tx) => {
    let contact = conversation.contactId
      ? await tx.contact.findUnique({ where: { id: conversation.contactId } })
      : await findContactByIdentifiers({ workspaceId, identities: [identity] })

    if (!contact) {
      contact = await tx.contact.create({
        data: {
          workspaceId,
          name: contactName ?? `${providerName} ${conversation.externalChatId}`,
          ownerId: auth.user.id,
          leadSourceId: leadSource.id,
        },
      })
    } else if (!contact.leadSourceId) {
      await tx.contact.update({
        where: { id: contact.id },
        data: {
          name: contact.name || contactName,
          leadSourceId: leadSource.id,
        },
      })
    }

    const existingIdentity = await tx.contactIdentity.findUnique({
      where: {
        workspaceId_provider_externalId: {
          workspaceId,
          provider: identity.provider,
          externalId: identity.externalId,
        },
      },
    })

    if (!existingIdentity) {
      await tx.contactIdentity.create({
        data: {
          workspaceId,
          contactId: contact.id,
          provider: identity.provider,
          externalId: identity.externalId,
        },
      })
    } else if (existingIdentity.contactId !== contact.id) {
      await tx.contactIdentity.update({
        where: { id: existingIdentity.id },
        data: { contactId: contact.id },
      })
    }

    // Create lead or deal based on entityType
    if (entityType === 'lead') {
      // Create only lead
      const lead = await tx.lead.create({
        data: {
          workspaceId,
          contactId: contact.id,
          title: dealTitle || `${providerName}: ${contact.name}`,
          name: contact.name,
          leadSourceId: leadSource.id,
          utmSource: conversation.channelAccount.provider.toLowerCase(),
          status: leadStatus ?? 'NEW',
        },
      })

      await tx.conversation.update({
        where: { id },
        data: { contactId: contact.id },
      })

      return { contact, lead, deal: null }
    } else {
      // Create deal (existing logic)
      const deal = await tx.deal.create({
        data: {
          workspaceId,
          pipelineId: pipelineId!,
          stageId: stageId!,
          contactId: contact.id,
          ownerId: auth.user.id,
          title: dealTitle!,
          valueCents,
          leadSource: leadSource.slug,
          leadSourceId: leadSource.id,
        },
      })

      await tx.conversation.update({
        where: { id },
        data: { contactId: contact.id, dealId: deal.id },
      })

      await tx.timelineEvent.create({
        data: {
          workspaceId,
          entityType: "deal",
          entityId: deal.id,
          type: "deal_created",
          payloadJson: { source: "telegram", conversationId: id },
        },
      })

      return { contact, deal, lead: null }
    }
  })

  if (entityType === 'lead' && result.lead) {
    return NextResponse.json({
      contact: { id: result.contact.id, name: result.contact.name },
      lead: { id: result.lead.id, title: result.lead.title },
    })
  } else if (result.deal) {
    return NextResponse.json({
      contact: { id: result.contact.id, name: result.contact.name },
      deal: { id: result.deal.id, title: result.deal.title },
    })
  }
  
  return NextResponse.json({ error: "Failed to create entity" }, { status: 500 })
}
