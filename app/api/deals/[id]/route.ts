import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  getCustomFieldValidationMessage,
} from "@/lib/server/custom-fields"
import {
  getEntityPreferenceErrorMessage,
} from "@/lib/server/entity-preferences"
import { serializeDeal } from "@/lib/server/services/deal/deal.serializer"
import { dealService } from "@/lib/server/services/deal/deal.service"
import {
  DEAL_VERSION_CONFLICT_ERROR,
  dealManagementService,
} from "@/lib/server/services/deal-management.service"
import { getOwnerNotEligibleMessage } from "@/lib/server/services/deal/owner-eligibility"
import { isSupportedCurrencyInput } from "@/lib/currency"

const jsonValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.date(),
  z.array(z.string()),
  z.array(z.number()),
  z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  z.null(),
])

const customFieldValueSchema = z.object({
  fieldId: z.string().min(1),
  value: jsonValueSchema,
})

const updateSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  pipelineId: z.string().optional(),
  stageId: z.string().optional(),
  contactId: z.string().nullable().optional(),
  ownerId: z.string().nullable().optional(),
  serviceTypeId: z.string().trim().min(1).nullable().optional(),
  universityId: z.string().trim().min(1).nullable().optional(),
  facultyId: z.string().trim().min(1).nullable().optional(),
  programId: z.string().trim().min(1).nullable().optional(),
  valueCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  boardOrder: z.number().int().min(0).optional(),
  currency: z.string().trim().min(1).max(10).optional(),
  // Status bosqich turidan kelib chiqadi; aniq qiymat faqat open/won/lost
  status: z.enum(["open", "won", "lost"]).optional(),
  leadSource: z.string().trim().nullable().optional(),
  leadSourceId: z.string().trim().nullable().optional(),
  customFields: z.array(customFieldValueSchema).optional(),
})

interface RouteParams {
  id: string
}

export const GET = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "deals", "view"))) {
    return NextResponse.json({ error: "Missing permission: deals:view" }, { status: 403 })
  }

  const { id } = params!
  const deal = await serializeDeal(auth.workspace.id, id)
  if (!deal) return NextResponse.json({ error: "Deal not found" }, { status: 404 })

  if (!(await canAccessEntity(auth, deal, "deals:view_all"))) {
    return NextResponse.json({ error: "Forbidden: No access to this deal" }, { status: 403 })
  }

  return NextResponse.json({ deal })
})

export const PATCH = withAuth<RouteParams>(async (req, auth, params) => {
  const { id } = params!
  if (!(await hasResourceActionForAuth(auth, "deals", "edit"))) {
    return NextResponse.json({ error: "Missing permission: deals:edit" }, { status: 403 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const body = parsed.data
  if (body.currency && !isSupportedCurrencyInput(body.currency)) {
    return NextResponse.json(
      { error: "Unsupported currency. Allowed: USD, UZS, RUB, EUR, TR" },
      { status: 400 }
    )
  }

  const workspaceId = auth.workspace.id
  const deal = await dealService.findById(id, workspaceId)
  if (!deal) return NextResponse.json({ error: "Deal not found" }, { status: 404 })

  if (!(await canAccessEntity(auth, deal, "deals:edit_all"))) {
    return NextResponse.json({ error: "Forbidden: No edit access" }, { status: 403 })
  }
  const versionHeader = Number.parseInt(req.headers.get("x-deal-version") || "0", 10)
  const currentVersion = Number.isFinite(versionHeader) && versionHeader > 0 ? versionHeader : 0
  try {
    const result = await dealManagementService.updateDeal(auth, id, body, currentVersion)
    return NextResponse.json({ deal: result })

  } catch (error) {
      if (error instanceof Error && error.message === DEAL_VERSION_CONFLICT_ERROR) {
        const currentDeal = await serializeDeal(workspaceId, id)
        return NextResponse.json(
          {
            error: "Bitim boshqa foydalanuvchi tomonidan o'zgartirilgan",
            code: "VERSION_CONFLICT",
            currentDeal,
          },
          { status: 409 }
        )
      }
      if (error instanceof Error && error.name === "OwnerNotEligibleError") {
        return NextResponse.json({ error: error.message || getOwnerNotEligibleMessage("deals") }, { status: 400 })
      }
      if (error instanceof Error && error.message === "Not found") {
        return NextResponse.json({ error: "Deal not found" }, { status: 404 })
      }
      // Kutilmagan xato (Prisma, TypeError) matni foydalanuvchiga chiqmaydi: uni umumiy handler loglaydi
      if (!(error instanceof Error) || (error.name !== "Error" && error.name !== "CustomFieldValidationError")) {
        throw error
      }
      return NextResponse.json({
        error:
          getEntityPreferenceErrorMessage(error) !== "Invalid entity preference input"
            ? getEntityPreferenceErrorMessage(error)
            : error.name === "CustomFieldValidationError"
              ? getCustomFieldValidationMessage(error)
              : error.message,
      }, { status: 400 })
  }
})

export const DELETE = withAuth<RouteParams>(async (req, auth, params) => {
  const { id } = params!
  if (!(await hasResourceActionForAuth(auth, "deals", "delete"))) {
    return NextResponse.json({ error: "Missing permission: deals:delete" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id
  const deal = await dealService.findById(id, workspaceId)
  if (!deal) return NextResponse.json({ error: "Deal not found" }, { status: 404 })
  
  if (!(await canAccessEntity(auth, deal, "deals:delete_all"))) {
    return NextResponse.json({ error: "Forbidden: No delete access" }, { status: 403 })
  }

  await dealManagementService.deleteDeal(workspaceId, id, auth.user.id)

  return NextResponse.json({ success: true })
})
