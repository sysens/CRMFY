import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, handleApiError } from "@/lib/server/responses"
import { getPenaltyRules, upsertPenaltyRule } from "@/lib/server/services/salary.service"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  try {
    const rules = await getPenaltyRules(auth.workspace.id)
    return jsonSuccess({ rules })
  } catch (err) {
    return handleApiError(err, "salary.penalty_rules.list")
  }
})

const upsertSchema = z.object({
  code: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(255),
  amountCents: z.number().int().min(0),
  thresholdMinutes: z.number().int().min(0).nullable().optional(),
  enabled: z.boolean().optional().default(true),
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
      return forbidden("Missing permission: workspace:manage")
    }

    const parsed = upsertSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten())
    }

    const rule = await upsertPenaltyRule({
      workspaceId: auth.workspace.id,
      code: parsed.data.code,
      label: parsed.data.label,
      amountCents: parsed.data.amountCents,
      thresholdMinutes: parsed.data.thresholdMinutes ?? null,
      enabled: parsed.data.enabled,
    })

    return jsonSuccess({ rule })
  } catch (err) {
    return handleApiError(err, "salary.penalty_rules.upsert")
  }
})
