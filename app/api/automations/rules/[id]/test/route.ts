import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { NotFoundError } from "@/lib/server/errors"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { automationTestRunService } from "@/lib/server/services/automation-test-run"
import { jsonObjectSchema } from "@/lib/server/services/automation-rule/automation-rule.schemas"

interface RouteParams {
  params: Promise<{ id: string }>
}

const testPayloadSchema = z.object({
  entityType: z.string().trim().min(1).nullable().optional(),
  entityId: z.string().trim().min(1).nullable().optional(),
  inputJson: jsonObjectSchema.nullable().optional(),
})

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  // Test-run AutomationRun yozuvlarini yaratadi — tahrirlash huquqi talab qilinadi (S29).
  if (!(await hasResourceActionForAuth(auth, "automations", "edit"))) {
    return NextResponse.json({ error: "Missing permission: automations:edit" }, { status: 403 })
  }

  const { id } = await params
  const parsed = testPayloadSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const run = await automationTestRunService.createDryRun({
      workspaceId: auth.workspace.id,
      ruleId: id,
      entityType: parsed.data.entityType ?? "deal",
      entityId: parsed.data.entityId ?? null,
      inputJson: parsed.data.inputJson ?? null,
    })
    return NextResponse.json(run, { status: 201 })
  } catch (error) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: "Robot topilmadi" }, { status: 404 })
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to run automation test" },
      { status: 400 }
    )
  }
}
