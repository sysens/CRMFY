import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { buildContactSearchWhere } from "@/lib/server/contact-search"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { jsonSuccess, badRequest, forbidden } from "@/lib/server/responses"
import { sanitizeSearchQuery } from "@/lib/server/sanitize"

const contactLookupSchema = z.object({
  q: z.string().max(200).transform((value) => sanitizeSearchQuery(value)).pipe(z.string().min(1)),
})

/**
 * Ariza uchun mijoz tanlash. Ariza istalgan mijozga yaratiladi, shuning uchun qidiruv
 * mas'ulga bog'liq emas; kontaktning faqat tanlash uchun kerakli maydonlari qaytariladi.
 */
export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "create"))) {
    return forbidden("Missing permission: applications:create")
  }

  const parsed = contactLookupSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
  if (!parsed.success) {
    return badRequest("Qidiruv matnini kiriting")
  }

  const { q } = parsed.data
  const contacts = await auth.db.contact.findMany({
    where: {
      workspaceId: auth.workspace.id,
      deletedAt: null,
      archivedAt: null,
      ...buildContactSearchWhere(q),
    },
    select: { id: true, name: true, email: true, phone: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  })

  return jsonSuccess({ contacts })
}, { requiredModule: "education" })
