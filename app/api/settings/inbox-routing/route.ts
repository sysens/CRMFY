import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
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
      return badRequest("Invalid body", parsed.error.flatten())
    }

    const { mode, backfillAssignedUsers, distribution } = parsed.data
    const workspaceId = auth.workspace.id

    const workspace = await prisma.workspace.update({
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

    let backfilledCount = 0
    if (mode === "centralized" && backfillAssignedUsers) {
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
      { workspaceId, mode, backfilledCount },
      "[settings] inbox routing mode updated"
    )

    return jsonSuccess({
      mode: workspace.inboxRoutingMode,
      distribution: {
        roleName: workspace.leadDistributionRoleName,
        requireOnline: workspace.leadDistributionRequireOnline,
      },
      backfilledConversations: backfilledCount,
    })
  } catch (err) {
    return handleApiError(err, "settings.inbox_routing.patch")
  }
})
