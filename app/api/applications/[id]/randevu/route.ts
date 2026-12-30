import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { invalidateEntityCache } from "@/lib/server/db/cache"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/responses"

const randevuUpdateSchema = z.object({
  randevuRegistrationNumber: z.string().trim().max(100).optional(),
  randevuDocumentNumber: z.string().trim().max(100).optional(),
  randevuPhone: z.string().trim().max(50).optional(),
  randevuEmail: z.string().trim().max(255).optional(),
})

type Params = { id: string }

/** Arizadagi mijozning randevu ma'lumotlari: kontakt boshqa xodimniki bo'lsa ham ariza muharriri saqlay oladi. */
export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "edit"))) {
    return forbidden("Missing permission: applications:edit")
  }

  const parsed = randevuUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten())
  }

  const applicationId = params?.id
  if (!applicationId) return badRequest("Application ID required")

  const workspaceId = auth.workspace.id
  const application = await auth.db.application.findFirst({
    where: { id: applicationId, workspaceId, contact: { deletedAt: null } },
    select: {
      contact: {
        select: {
          id: true,
          randevuRegistrationNumber: true,
          randevuDocumentNumber: true,
          randevuPhone: true,
          randevuEmail: true,
        },
      },
    },
  })
  if (!application) return notFound("Ariza topilmadi")

  const { id: contactId, ...previous } = application.contact
  await auth.db.contact.update({ where: { id: contactId }, data: parsed.data })
  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "contact",
    entityId: contactId,
    userId: auth.user.id,
    workspaceId,
    payload: { applicationId, old: previous, new: parsed.data },
  })
  await invalidateEntityCache("contacts", workspaceId)

  return jsonSuccess({ success: true })
}, { requiredModule: "tr_residence" })
