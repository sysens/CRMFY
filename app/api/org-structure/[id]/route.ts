import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { orgStructureService } from "@/lib/server/services"

import { withOrgStructureErrors } from "../_errors"

const updateSchema = z.object({
  parentId: z.string().trim().optional().nullable(),
  name: z.string().trim().min(1, "Nomini kiriting").max(120, "Nomi 120 ta belgidan oshmasin").optional(),
  managerUserId: z.string().trim().optional().nullable(),
  sortOrder: z
    .number()
    .int("Tartib raqami butun son bo'lsin")
    .min(-100000, "Tartib raqami -100000 dan kichik bo'lmasin")
    .max(100000, "Tartib raqami 100000 dan oshmasin")
    .optional(),
  isActive: z.boolean().optional(),
  branchId: z.string().trim().optional().nullable(),
  address: z.string().trim().max(255, "Manzil 255 ta belgidan oshmasin").optional().nullable(),
})

export const PATCH = withAuth<{ id: string }>(
  async (req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
      return forbidden("Missing permission: settings:edit")
    }

    const parsed = updateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0].message, parsed.error.flatten().fieldErrors)
    }

    const data = parsed.data
    return withOrgStructureErrors(async () => {
      const orgUnit = await orgStructureService.update(auth.workspace.id, params.id, data)
      if (!orgUnit) {
        return notFound("Org unit topilmadi")
      }

      return jsonSuccess({ orgUnit })
    })
  }
)

export const DELETE = withAuth<{ id: string }>(
  async (_req: NextRequest, auth: AuthenticatedContext, params: { id: string }) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
      return forbidden("Missing permission: settings:edit")
    }

    return withOrgStructureErrors(async () => {
      const deleted = await orgStructureService.delete(auth.workspace.id, params.id)
      if (!deleted) {
        return notFound("Org unit topilmadi")
      }

      return jsonSuccess({ ok: true })
    })
  }
)
