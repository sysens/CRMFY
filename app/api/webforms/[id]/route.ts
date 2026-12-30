import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { prisma } from "@/lib/server/db"
import {
  generateWebformWebhookUrl,
  getWebformSettingsPermissions,
  successRedirectUrlSchema,
  toWebformResponse,
  webformFieldSchema,
} from "@/lib/server/webforms/admin"
import { isClosedWebformStage } from "@/lib/server/webforms/lead-status"
import { getTurnstileConfigError } from "@/lib/server/webforms/turnstile"
import {
  encryptWebformWebhookSecret,
  generateWebformWebhookSecret,
} from "@/lib/server/webforms/webhook-auth"

type RouteParams = { id: string }

const updateSchema = z.object({
  name: z.string().trim().min(1, "Nom kiritilishi shart").max(200, "Nom 200 belgidan oshmasin").optional(),
  pipelineId: z.string().min(1, "Voronkani tanlang").optional(),
  stageId: z.string().min(1, "Bosqichni tanlang").optional(),
  fieldsJson: z.array(webformFieldSchema).max(50, "Maydonlar soni 50 tadan oshmasin").optional(),
  enabled: z.boolean().optional(),
  webhookEnabled: z.boolean().optional(),
  successRedirectUrl: successRedirectUrlSchema.optional(),
})

export const GET = withAuth<RouteParams>(
  async (req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
    const permissions = await getWebformSettingsPermissions(auth)
    if (!permissions.canView) {
      return NextResponse.json({ error: "Missing permission: settings:view" }, { status: 403 })
    }

    const webform = await prisma.webform.findFirst({
      where: { id: params.id, workspaceId: auth.workspace.id, deletedAt: null },
      include: { pipeline: true, stage: true, _count: { select: { submissions: true } } },
    })

    if (!webform) {
      return NextResponse.json({ error: "Veb-forma topilmadi" }, { status: 404 })
    }

    return NextResponse.json({
      webform: toWebformResponse(webform),
      webhookUrl: generateWebformWebhookUrl(req, webform.id),
      publicFormAvailable: getTurnstileConfigError() === null,
      permissions: { canEdit: permissions.canEdit },
    })
  }
)

export const PUT = withAuth<RouteParams>(
  async (req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
    const permissions = await getWebformSettingsPermissions(auth)
    if (!permissions.canEdit) {
      return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
    }

    const existing = await prisma.webform.findFirst({
      where: { id: params.id, workspaceId: auth.workspace.id, deletedAt: null },
    })
    if (!existing) {
      return NextResponse.json({ error: "Veb-forma topilmadi" }, { status: 404 })
    }

    const parsed = updateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message, issues: parsed.error.flatten() }, { status: 400 })
    }

    const { pipelineId, stageId, successRedirectUrl, webhookEnabled, ...rest } = parsed.data

    if (pipelineId) {
      const pipeline = await prisma.pipeline.findFirst({
        where: { id: pipelineId, workspaceId: auth.workspace.id, deletedAt: null },
      })
      if (!pipeline) {
        return NextResponse.json({ error: "Voronka topilmadi" }, { status: 404 })
      }
    }

    if (stageId) {
      const targetPipelineId = pipelineId || existing.pipelineId
      const stage = await prisma.stage.findFirst({
        where: { id: stageId, pipelineId: targetPipelineId, workspaceId: auth.workspace.id, deletedAt: null },
      })
      if (!stage) {
        return NextResponse.json({ error: "Bosqich topilmadi" }, { status: 404 })
      }
      if (isClosedWebformStage(stage)) {
        return NextResponse.json({ error: "Yakuniy bosqichni tanlab bo'lmaydi. Ochiq bosqichni tanlang." }, { status: 400 })
      }
    }

    // Webhook o'chiq → yoqiq holatga o'tkazilayotganda secret yo'q bo'lsa — yangisini yaratamiz
    // (imzo darhol majburiy bo'ladi). Allaqachon yoqilgan legacy (secret'siz) forma boshqa maydon
    // tahrirlanganda buzilmasligi uchun avtomatik yaratilmaydi — admin "Kalit yaratish" tugmasidan foydalanadi.
    const shouldGenerateSecret = webhookEnabled === true && !existing.webhookEnabled && !existing.webhookSecret
    const generatedSecret = shouldGenerateSecret ? generateWebformWebhookSecret() : null

    const webform = await prisma.webform.update({
      where: { id: existing.id },
      data: {
        ...rest,
        ...(pipelineId !== undefined ? { pipelineId } : {}),
        ...(stageId !== undefined ? { stageId } : {}),
        ...(webhookEnabled !== undefined ? { webhookEnabled } : {}),
        ...(successRedirectUrl !== undefined ? { successRedirectUrl } : {}),
        ...(generatedSecret ? { webhookSecret: encryptWebformWebhookSecret(generatedSecret) } : {}),
      },
      include: { pipeline: true, stage: true },
    })

    await recordAuditLog({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
      action: "webform.update",
      entityType: "webform",
      entityId: webform.id,
      payload: {
        fields: Object.keys(parsed.data),
        ...(webhookEnabled !== undefined ? { webhookEnabled } : {}),
        ...(generatedSecret ? { webhookSecretGenerated: true } : {}),
      },
      req,
    })

    return NextResponse.json({
      webform: toWebformResponse(webform),
      ...(generatedSecret ? { webhookSecret: generatedSecret } : {}),
    })
  }
)

export const DELETE = withAuth<RouteParams>(
  async (req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
    const permissions = await getWebformSettingsPermissions(auth)
    if (!permissions.canEdit) {
      return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
    }

    const existing = await prisma.webform.findFirst({
      where: { id: params.id, workspaceId: auth.workspace.id, deletedAt: null },
      select: { id: true, name: true },
    })
    if (!existing) {
      return NextResponse.json({ error: "Veb-forma topilmadi" }, { status: 404 })
    }

    await prisma.webform.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    })

    await recordAuditLog({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
      action: "webform.delete",
      entityType: "webform",
      entityId: existing.id,
      payload: { name: existing.name },
      req,
    })

    return NextResponse.json({ success: true })
  }
)
