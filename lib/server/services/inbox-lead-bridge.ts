/**
 * Inbox → Lead bridge.
 *
 * Centralized inbox routing mode'da messenger orqali kelgan har bir yangi
 * suhbat uchun avtomatik Lead yaratamiz. Lead "UNASSIGNED" stage'iga
 * tushadi va ownerId=null bo'ladi — admin yoki round-robin robot uni
 * keyinroq Operator'ga biriktirsin.
 *
 * Per-user mode'da hech narsa qilinmaydi (backward compat).
 */

import type { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import { emitEvent } from "@/lib/server/events"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { logger } from "@/lib/server/logger"
import { Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { broadcastRealtime } from "@/lib/server/realtime"
import {
  distributeUnassignedLead,
  isEligibleLeadDistributionOwner,
  requeueLeadForDistribution,
} from "@/lib/server/services/lead-distribution.service"

const OPEN_LEAD_STATUSES = ["UNASSIGNED", "NEW", "CONTACTED"]

type OpenLeadForBridge = {
  id: string
  status: string
  ownerId: string | null
}

interface EnsureLeadParams {
  workspaceId: string
  conversationId: string
  contactId: string
  /** Provider slug (zernio uchun "instagram"/"facebook", boshqalar uchun "telegram"/"whatsapp"). */
  provider: Provider | string
  /** Human-readable lead source name (e.g. "Instagram", "Telegram"). */
  providerLabel?: string
}

export interface EnsureLeadResult {
  leadId: string | null
  created: boolean
  skipped: "per_user_mode" | "lead_exists" | null
}

async function reconcileExistingOpenLead(params: {
  workspaceId: string
  lead: OpenLeadForBridge
}): Promise<void> {
  if (params.lead.ownerId) {
    const ownerEligible = await isEligibleLeadDistributionOwner({
      workspaceId: params.workspaceId,
      userId: params.lead.ownerId,
    })

    if (ownerEligible) {
      return
    }

    await requeueLeadForDistribution({
      workspaceId: params.workspaceId,
      leadId: params.lead.id,
      reason: "invalid_owner",
    })
    await distributeUnassignedLead({
      workspaceId: params.workspaceId,
      leadId: params.lead.id,
    })
    return
  }

  if (params.lead.status !== "UNASSIGNED") {
    await requeueLeadForDistribution({
      workspaceId: params.workspaceId,
      leadId: params.lead.id,
      reason: "invalid_owner",
    })
  }

  await distributeUnassignedLead({
    workspaceId: params.workspaceId,
    leadId: params.lead.id,
  })
}

/**
 * Centralized mode'da yangi conversation uchun Lead yaratadi (yoki mavjudni qaytaradi).
 * Per-user mode'da hech qanday Lead yaratmaydi va `skipped: "per_user_mode"` qaytaradi.
 */
export async function ensureLeadForConversation(params: EnsureLeadParams): Promise<EnsureLeadResult> {
  try {
    const workspace = await prisma.workspace.findUnique({
      where: { id: params.workspaceId },
      select: { inboxRoutingMode: true },
    })

    if (workspace?.inboxRoutingMode !== "centralized") {
      return { leadId: null, created: false, skipped: "per_user_mode" }
    }

    // Conversation'ga allaqachon ochiq Lead biriktirilganmi?
    const conversation = await prisma.conversation.findUnique({
      where: { id: params.conversationId },
      select: { leadId: true, contactId: true },
    })

    if (conversation?.leadId) {
      const existingLead = await prisma.lead.findFirst({
        where: {
          id: conversation.leadId,
          workspaceId: params.workspaceId,
          deletedAt: null,
          status: { in: OPEN_LEAD_STATUSES },
        },
        select: { id: true, status: true, ownerId: true },
      })
      if (existingLead) {
        await reconcileExistingOpenLead({
          workspaceId: params.workspaceId,
          lead: existingLead,
        })
        return { leadId: existingLead.id, created: false, skipped: "lead_exists" }
      }
    }

    // Contact uchun ochiq Lead bormi?
    const openLeadForContact = await prisma.lead.findFirst({
      where: {
        workspaceId: params.workspaceId,
        contactId: params.contactId,
        deletedAt: null,
        status: { in: OPEN_LEAD_STATUSES },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, ownerId: true },
    })

    if (openLeadForContact) {
      // Conversation'ni shu Lead'ga bog'laymiz
      await prisma.conversation.update({
        where: { id: params.conversationId },
        data: { leadId: openLeadForContact.id },
      })
      await reconcileExistingOpenLead({
        workspaceId: params.workspaceId,
        lead: openLeadForContact,
      })
      return { leadId: openLeadForContact.id, created: false, skipped: "lead_exists" }
    }

    // Lead source'ni topamiz/yaratamiz
    const providerStr = String(params.provider).toLowerCase()
    const label =
      params.providerLabel ?? providerStr.charAt(0).toUpperCase() + providerStr.slice(1)
    const leadSource = await ensureLeadSource(params.workspaceId, providerStr, label)

    // Contact ma'lumotlari — title yaratish uchun
    const contact = await prisma.contact.findUnique({
      where: { id: params.contactId },
      select: { name: true, phone: true, email: true },
    })
    const title =
      contact?.name?.trim() ||
      contact?.phone ||
      contact?.email ||
      `${label} mijozi`

    const lead = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const createdLead = await tx.lead.create({
        data: {
          workspaceId: params.workspaceId,
          contactId: params.contactId,
          ownerId: null,
          title,
          status: "UNASSIGNED",
          leadSourceId: leadSource.id,
        },
        select: { id: true },
      })

      await tx.conversation.update({
        where: { id: params.conversationId },
        data: { leadId: createdLead.id },
      })

      return createdLead
    })

    // `lead.created` event emit qilamiz — automation/round-robin robot triggerlangani uchun
    await emitEvent({
      name: "lead.created",
      workspaceId: params.workspaceId,
      entityType: TimelineEntityType.lead,
      entityId: lead.id,
      payload: {
        source: "inbox.auto_lead",
        provider: providerStr,
        status: "UNASSIGNED",
        contactId: params.contactId,
        conversationId: params.conversationId,
      },
    })

    await broadcastRealtime(params.workspaceId, {
      type: "lead.created",
      payload: {
        leadId: lead.id,
        source: "inbox.auto_lead",
        provider: providerStr,
        status: "UNASSIGNED",
        contactId: params.contactId,
        conversationId: params.conversationId,
        sourceTs: Date.now(),
      },
    })

    logger.info(
      { workspaceId: params.workspaceId, leadId: lead.id, conversationId: params.conversationId, provider: providerStr },
      "[inbox] Auto-created UNASSIGNED lead for incoming conversation"
    )

    // Round-robin tarqatishni darhol urinib ko'ramiz. Agar online operator
    // yo'q bo'lsa, lid UNASSIGNED da qoladi va admin qo'lda biriktiradi.
    try {
      await distributeUnassignedLead({
        workspaceId: params.workspaceId,
        leadId: lead.id,
      })
    } catch (distributionError) {
      logger.error(
        { err: distributionError, workspaceId: params.workspaceId, leadId: lead.id },
        "[inbox] Distribution attempt failed — lead remains UNASSIGNED"
      )
    }

    return { leadId: lead.id, created: true, skipped: null }
  } catch (err) {
    // Lead yaratish xatoligi messaging oqimini buzmasligi kerak
    logger.error(
      { err, workspaceId: params.workspaceId, conversationId: params.conversationId },
      "[inbox] Failed to ensure lead for conversation"
    )
    return { leadId: null, created: false, skipped: null }
  }
}
