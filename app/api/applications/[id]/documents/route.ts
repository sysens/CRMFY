import { NextRequest } from "next/server"
import { z } from "zod"
import { DocStatus } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { jsonSuccess, badRequest, notFound } from "@/lib/server/response"

const documentCreateSchema = z.object({
  templateId: z.string().cuid().optional().nullable(),
  name: z.string().min(1).max(200),
  status: z.nativeEnum(DocStatus).default(DocStatus.MISSING),
  fileUrl: z.string().url().optional().nullable(),
  notes: z.string().optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
})

const documentUpdateSchema = z.object({
  status: z.nativeEnum(DocStatus).optional(),
  fileUrl: z.string().url().optional().nullable(),
  notes: z.string().optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
})

type Params = { id: string }

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  const application = await prisma.application.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Application not found")

  const documents = await prisma.applicationDocument.findMany({
    where: { applicationId: params?.id },
    include: { template: true },
    orderBy: { createdAt: "asc" },
  })

  return jsonSuccess({ documents })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  const parsed = documentCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const application = await prisma.application.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Application not found")

  const document = await prisma.applicationDocument.create({
    data: {
      applicationId: params?.id!,
      templateId: parsed.data.templateId,
      name: parsed.data.name,
      status: parsed.data.status,
      fileUrl: parsed.data.fileUrl,
      notes: parsed.data.notes,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
      uploadedAt: parsed.data.fileUrl ? new Date() : null,
    },
    include: { template: true },
  })

  return jsonSuccess({ document }, 201)
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  const url = new URL(req.url)
  const documentId = url.searchParams.get("documentId")
  
  if (!documentId) return badRequest("Document ID required")

  const parsed = documentUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const application = await prisma.application.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Application not found")

  const existing = await prisma.applicationDocument.findFirst({
    where: { id: documentId, applicationId: params?.id },
  })
  if (!existing) return notFound("Document not found")

  const updateData: Record<string, unknown> = { ...parsed.data }
  
  if (parsed.data.expiresAt) {
    updateData.expiresAt = new Date(parsed.data.expiresAt)
  }
  
  if (parsed.data.fileUrl && !existing.uploadedAt) {
    updateData.uploadedAt = new Date()
  }

  if (parsed.data.status === DocStatus.VERIFIED && !existing.verifiedAt) {
    updateData.verifiedAt = new Date()
  }

  const document = await prisma.applicationDocument.update({
    where: { id: documentId },
    data: updateData,
    include: { template: true },
  })

  return jsonSuccess({ document })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  const url = new URL(req.url)
  const documentId = url.searchParams.get("documentId")
  
  if (!documentId) return badRequest("Document ID required")

  const application = await prisma.application.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Application not found")

  await prisma.applicationDocument.delete({
    where: { id: documentId },
  })

  return jsonSuccess({ success: true })
})
