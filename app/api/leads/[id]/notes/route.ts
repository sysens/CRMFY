import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { canAccessLead } from "@/lib/server/services/lead-access"
import { validateCsrfToken } from "@/lib/server/csrf"
import { createMentionNotifications } from "@/lib/server/mention-notifications"
import { broadcastLeadUpdated } from "@/lib/server/services/lead-management.service"
import { leadService } from "@/lib/server/services/lead.service"
import { noteService } from "@/lib/server/services/note"

const createSchema = z.object({
  body: z.string().trim().min(1).max(10000),
})

type RouteParams = { id: string }

export const GET = withAuth<RouteParams>(async (_req: NextRequest, auth: AuthenticatedContext, params) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return NextResponse.json({ error: "Missing permission: leads:view" }, { status: 403 })
  }

  const { id } = params!
  const lead = await leadService.findById(id, auth.workspace.id)
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessLead(auth, lead, "leads:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const notes = await noteService.list({
    workspaceId: auth.workspace.id,
    leadId: lead.id,
  })

  return NextResponse.json({ notes })
})

export const POST = withAuth<RouteParams>(async (req: NextRequest, auth: AuthenticatedContext, params) => {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
    return NextResponse.json({ error: "Missing permission: leads:edit" }, { status: 403 })
  }

  const { id } = params!
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const lead = await leadService.findById(id, auth.workspace.id)
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessLead(auth, lead, "leads:edit_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const note = await noteService.create({
    workspaceId: auth.workspace.id,
    leadId: lead.id,
    authorId: auth.user.id,
    body: parsed.data.body,
  })

  await createMentionNotifications({
    auth,
    body: parsed.data.body,
    entity: lead,
    entityTitle: lead.title || lead.name || "Lid",
    entityType: "lead",
    workspaceId: auth.workspace.id,
  })

  // Hamkasblarning ochiq oynasida eslatma, kartada esa uning soni darhol yangilanadi
  await broadcastLeadUpdated(auth.workspace.id, {
    leadId: lead.id,
    status: lead.status,
    ownerId: lead.ownerId,
    previousStatus: lead.status,
    previousOwnerId: lead.ownerId,
  })

  return NextResponse.json({ note })
})
