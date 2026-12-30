import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { prisma } from "@/lib/server/db"
import {
  getWebformSettingsPermissions,
  successRedirectUrlSchema,
  toWebformResponse,
  webformFieldSchema,
} from "@/lib/server/webforms/admin"
import { isClosedWebformStage } from "@/lib/server/webforms/lead-status"
import {
  encryptWebformWebhookSecret,
  generateWebformWebhookSecret,
} from "@/lib/server/webforms/webhook-auth"

const createSchema = z.object({
  name: z.string().trim().min(1, "Nom kiritilishi shart").max(200, "Nom 200 belgidan oshmasin"),
  pipelineId: z.string().min(1, "Voronkani tanlang"),
  stageId: z.string().min(1, "Bosqichni tanlang"),
  fieldsJson: z.array(webformFieldSchema).max(50, "Maydonlar soni 50 tadan oshmasin").default([
    { key: "name", label: "Name", type: "text", required: true },
    { key: "email", label: "Email", type: "email", required: true },
    { key: "phone", label: "Phone", type: "phone", required: false },
    { key: "message", label: "Message", type: "textarea", required: false },
  ]),
  enabled: z.boolean().optional().default(true),
  webhookEnabled: z.boolean().optional().default(false),
  successRedirectUrl: successRedirectUrlSchema.optional(),
})

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  const permissions = await getWebformSettingsPermissions(auth)
  if (!permissions.canView) {
    return NextResponse.json({ error: "Missing permission: settings:view" }, { status: 403 })
  }

  const webforms = await prisma.webform.findMany({
    where: { workspaceId: auth.workspace.id, deletedAt: null },
    include: { pipeline: true, stage: true, _count: { select: { submissions: true } } },
    orderBy: { createdAt: "desc" },
  })

  return NextResponse.json({
    webforms: webforms.map((webform) => toWebformResponse(webform)),
    permissions: { canEdit: permissions.canEdit },
  })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const permissions = await getWebformSettingsPermissions(auth)
  if (!permissions.canEdit) {
    return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message, issues: parsed.error.flatten() }, { status: 400 })
  }

  const { pipelineId, stageId, name, fieldsJson, enabled, webhookEnabled, successRedirectUrl } = parsed.data

  const pipeline = await prisma.pipeline.findFirst({
    where: { id: pipelineId, workspaceId: auth.workspace.id, deletedAt: null },
  })
  if (!pipeline) {
    return NextResponse.json({ error: "Voronka topilmadi" }, { status: 404 })
  }

  const stage = await prisma.stage.findFirst({
    where: { id: stageId, pipelineId, workspaceId: auth.workspace.id, deletedAt: null },
  })
  if (!stage) {
    return NextResponse.json({ error: "Bosqich topilmadi" }, { status: 404 })
  }
  if (isClosedWebformStage(stage)) {
    return NextResponse.json({ error: "Yakuniy bosqichni tanlab bo'lmaydi. Ochiq bosqichni tanlang." }, { status: 400 })
  }

  // Webhook yoqilgan holda yaratilsa darhol secret beriladi (legacy/unsigned rejim faqat eski formalar uchun)
  const webhookSecret = webhookEnabled ? generateWebformWebhookSecret() : null

  const webform = await prisma.webform.create({
    data: {
      workspaceId: auth.workspace.id,
      pipelineId,
      stageId,
      name,
      fieldsJson,
      enabled,
      webhookEnabled,
      webhookSecret: webhookSecret ? encryptWebformWebhookSecret(webhookSecret) : null,
      successRedirectUrl: successRedirectUrl ?? null,
    },
    include: { pipeline: true, stage: true },
  })

  await recordAuditLog({
    workspaceId: auth.workspace.id,
    userId: auth.user.id,
    action: "webform.create",
    entityType: "webform",
    entityId: webform.id,
    payload: { name, pipelineId, stageId, webhookEnabled, hasWebhookSecret: Boolean(webhookSecret) },
    req,
  })

  return NextResponse.json(
    {
      webform: toWebformResponse(webform),
      // Ochiq secret faqat settings:edit huquqli foydalanuvchiga va faqat shu javobda qaytariladi
      ...(webhookSecret ? { webhookSecret } : {}),
    },
    { status: 201 }
  )
})
