import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { prisma } from "@/lib/server/db"
import { getLeadStageStorageIds } from "@/lib/server/lead-stages"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { logger } from "@/lib/server/logger"
import { badRequest, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"

export const dynamic = "force-dynamic"

const INBOX_ROUTING_MODES = ["per_user", "centralized"] as const
type InboxRoutingMode = (typeof INBOX_ROUTING_MODES)[number]

function ensureAdmin(auth: AuthenticatedContext): boolean {
  return auth.membership?.role === "admin"
}

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!ensureAdmin(auth)) {
      return forbidden("Faqat workspace administratori uchun")
    }

    const workspace = await prisma.workspace.findUnique({
      where: { id: auth.workspace.id },
      select: {
        inboxRoutingMode: true,
        leadDistributionRoleName: true,
        leadDistributionRequireOnline: true,
      },
    })

    return jsonSuccess({
      mode: (workspace?.inboxRoutingMode as InboxRoutingMode) ?? "per_user",
      distribution: {
        roleName: workspace?.leadDistributionRoleName ?? "Operator",
        requireOnline: workspace?.leadDistributionRequireOnline ?? true,
      },
    })
  } catch (err) {
    return handleApiError(err, "settings.inbox_routing.get")
  }
})

const patchSchema = z.object({
  mode: z.enum(INBOX_ROUTING_MODES),
  /**
   * `centralized` ga o'tganda mavjud `assignedUserId === null` bo'lgan
   * suhbatlarni `channelAccount.userId` qiymati bilan to'ldirib chiqamiz —
   * shu bilan eski chatlar o'zining oldingi xodimida qoladi.
   */
  backfillAssignedUsers: z.boolean().optional().default(true),
  distribution: z
    .object({
      roleName: z.string().trim().min(1).max(64),
      requireOnline: z.boolean(),
    })
    .optional(),
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!ensureAdmin(auth)) {
      return forbidden("Faqat workspace administratori uchun")
    }

    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Maydonlar noto'g'ri to'ldirilgan.", parsed.error.flatten())
    }

    const { mode, backfillAssignedUsers, distribution } = parsed.data
    const workspaceId = auth.workspace.id

    if (mode === "centralized" && distribution) {
      // Nomi mos kelmagan rol bilan avtotaqsimlash jimgina to'xtab qoladi — lidlar hech kimga bormaydi
      const role = await prisma.customRole.findFirst({
        where: { workspaceId, name: { equals: distribution.roleName, mode: "insensitive" } },
        select: { id: true },
      })
      if (!role) {
        return badRequest(`"${distribution.roleName}" nomli rol topilmadi`)
      }
    }

    const { workspace, wasCentralized, movedLeadsCount } = await prisma.$transaction(async (tx: TransactionClient) => {
      const previous = await tx.workspace.findUnique({
        where: { id: workspaceId },
        select: { inboxRoutingMode: true },
      })
      const wasCentralized = previous?.inboxRoutingMode === "centralized"
      const updatedWorkspace = await tx.workspace.update({
        where: { id: workspaceId },
        data: {
          inboxRoutingMode: mode,
          ...(distribution
            ? {
                leadDistributionRoleName: distribution.roleName.trim(),
                leadDistributionRequireOnline: distribution.requireOnline,
              }
            : {}),
        },
        select: {
          id: true,
          inboxRoutingMode: true,
          leadDistributionRoleName: true,
          leadDistributionRequireOnline: true,
        },
      })

      if (mode !== "per_user") return { workspace: updatedWorkspace, wasCentralized, movedLeadsCount: 0 }

      // per_user rejimida "Saralanmaganlar" ustuni yashirin va avtotaqsimlash o'chiq — kutib turgan
      // lidlar hech kimga ko'rinmay qolmasligi uchun "Yangi lid"ga o'tadi
      const unassigned = { workspaceId, status: { in: getLeadStageStorageIds(workspaceId, "UNASSIGNED") } }
      const data = { status: "NEW", statusChangedAt: new Date() }
      const moved = await tx.lead.updateMany({ where: { ...unassigned, deletedAt: null }, data })
      // Savatchadagilar ham: keyin tiklansa, hech qaysi ustunda ko'rinmay qolmasin (xabardagi songa kirmaydi)
      await tx.lead.updateMany({ where: unassigned, data })
      return { workspace: updatedWorkspace, wasCentralized, movedLeadsCount: moved.count }
    })
    if (movedLeadsCount > 0) {
      await bumpDashboardCacheVersion(workspaceId)
      await createAuditLog({
        action: AuditAction.UPDATE,
        entityType: "lead",
        entityId: "bulk",
        payload: { action: "move", status: "NEW", count: movedLeadsCount, via: "inbox_routing" },
        userId: auth.user.id,
        workspaceId,
        req,
      })
    }

    let backfilledCount = 0
    // Faqat rejim almashganda: keyingi saqlashlarda saralanmagan chatlar akkaunt egasiga o'tib ketmasin
    if (mode === "centralized" && !wasCentralized && backfillAssignedUsers) {
      // assignedUserId NULL bo'lgan suhbatlarni channelAccount.userId qiymatiga moslab to'ldiramiz.
      // ChannelAccount.userId ham NULL bo'lsa o'sha suhbat UNASSIGNED qoladi (admin uchun ko'rinadi).
      const updated = await prisma.$executeRawUnsafe<number>(
        `UPDATE "Conversation" c
         SET "assignedUserId" = ca."userId"
         FROM "ChannelAccount" ca
         WHERE c."workspaceId" = $1
           AND c."channelAccountId" = ca."id"
           AND c."assignedUserId" IS NULL
           AND ca."userId" IS NOT NULL`,
        workspaceId
      )
      backfilledCount = Number(updated) || 0
    }

    logger.info(
      { workspaceId, mode, backfilledCount, movedLeadsCount },
      "[settings] inbox routing mode updated"
    )

    return jsonSuccess({
      mode: workspace.inboxRoutingMode,
      distribution: {
        roleName: workspace.leadDistributionRoleName,
        requireOnline: workspace.leadDistributionRequireOnline,
      },
      backfilledConversations: backfilledCount,
      movedLeadsCount,
    })
  } catch (err) {
    return handleApiError(err, "settings.inbox_routing.patch")
  }
})
