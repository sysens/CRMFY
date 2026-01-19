import { NextRequest } from "next/server"
import { z } from "zod"
import { CommissionType, CommissionStatus, Prisma } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { jsonSuccess, badRequest, notFound } from "@/lib/server/response"

const commissionCreateSchema = z.object({
  universityId: z.string().cuid(),
  programId: z.string().cuid().optional().nullable(),
  commissionType: z.nativeEnum(CommissionType).default(CommissionType.PERCENTAGE),
  commissionValue: z.number().int().positive(),
  currency: z.string().default("USD"),
  validFrom: z.string().datetime().optional().nullable(),
  validTo: z.string().datetime().optional().nullable(),
  notes: z.string().optional().nullable(),
})

const commissionUpdateSchema = z.object({
  commissionType: z.nativeEnum(CommissionType).optional(),
  commissionValue: z.number().int().positive().optional(),
  currency: z.string().optional(),
  validFrom: z.string().datetime().optional().nullable(),
  validTo: z.string().datetime().optional().nullable(),
  notes: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

const earningCreateSchema = z.object({
  applicationId: z.string().cuid(),
  commissionId: z.string().cuid().optional().nullable(),
  amount: z.number().int().positive(),
  currency: z.string().default("USD"),
  status: z.nativeEnum(CommissionStatus).default(CommissionStatus.PENDING),
  expectedDate: z.string().datetime().optional().nullable(),
  invoiceNumber: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
})

const earningUpdateSchema = z.object({
  status: z.nativeEnum(CommissionStatus).optional(),
  receivedDate: z.string().datetime().optional().nullable(),
  invoiceNumber: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const type = url.searchParams.get("type")
  const universityId = url.searchParams.get("universityId")

  if (type === "earnings") {
    const where: Prisma.CommissionEarningWhereInput = { workspaceId: auth.workspace.id }
    
    const earnings = await prisma.commissionEarning.findMany({
      where,
      include: {
        application: {
          include: {
            contact: { select: { id: true, name: true } },
            university: { select: { id: true, name: true } },
            program: { select: { id: true, name: true } },
          },
        },
        commission: true,
      },
      orderBy: { createdAt: "desc" },
    })

    const stats = await prisma.commissionEarning.groupBy({
      by: ["status"],
      where: { workspaceId: auth.workspace.id },
      _sum: { amount: true },
      _count: true,
    })

    return jsonSuccess({ earnings, stats })
  }

  const where: Prisma.UniversityCommissionWhereInput = { 
    workspaceId: auth.workspace.id,
    isActive: true,
  }
  if (universityId) where.universityId = universityId

  const commissions = await prisma.universityCommission.findMany({
    where,
    include: {
      university: { select: { id: true, name: true } },
      program: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  })

  return jsonSuccess({ commissions })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const type = url.searchParams.get("type")

  if (type === "earning") {
    const parsed = earningCreateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
    }

    const application = await prisma.application.findFirst({
      where: { id: parsed.data.applicationId, workspaceId: auth.workspace.id },
    })
    if (!application) return notFound("Application not found")

    const earning = await prisma.commissionEarning.create({
      data: {
        workspaceId: auth.workspace.id,
        applicationId: parsed.data.applicationId,
        commissionId: parsed.data.commissionId,
        amount: parsed.data.amount,
        currency: parsed.data.currency,
        status: parsed.data.status,
        expectedDate: parsed.data.expectedDate ? new Date(parsed.data.expectedDate) : null,
        invoiceNumber: parsed.data.invoiceNumber,
        notes: parsed.data.notes,
      },
      include: {
        application: {
          include: {
            contact: { select: { id: true, name: true } },
            university: { select: { id: true, name: true } },
          },
        },
      },
    })

    return jsonSuccess({ earning }, 201)
  }

  const parsed = commissionCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const university = await prisma.university.findFirst({
    where: { id: parsed.data.universityId, workspaceId: auth.workspace.id },
  })
  if (!university) return notFound("University not found")

  if (parsed.data.programId) {
    const program = await prisma.program.findFirst({
      where: { id: parsed.data.programId, universityId: parsed.data.universityId },
    })
    if (!program) return notFound("Program not found")
  }

  const commission = await prisma.universityCommission.create({
    data: {
      workspaceId: auth.workspace.id,
      universityId: parsed.data.universityId,
      programId: parsed.data.programId,
      commissionType: parsed.data.commissionType,
      commissionValue: parsed.data.commissionValue,
      currency: parsed.data.currency,
      validFrom: parsed.data.validFrom ? new Date(parsed.data.validFrom) : null,
      validTo: parsed.data.validTo ? new Date(parsed.data.validTo) : null,
      notes: parsed.data.notes,
    },
    include: {
      university: { select: { id: true, name: true } },
      program: { select: { id: true, name: true } },
    },
  })

  return jsonSuccess({ commission }, 201)
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const id = url.searchParams.get("id")
  const type = url.searchParams.get("type")

  if (!id) return badRequest("ID required")

  if (type === "earning") {
    const parsed = earningUpdateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
    }

    const existing = await prisma.commissionEarning.findFirst({
      where: { id, workspaceId: auth.workspace.id },
    })
    if (!existing) return notFound("Earning not found")

    const updateData: Record<string, unknown> = {}
    if (parsed.data.status !== undefined) updateData.status = parsed.data.status
    if (parsed.data.receivedDate !== undefined) {
      updateData.receivedDate = parsed.data.receivedDate ? new Date(parsed.data.receivedDate) : null
    }
    if (parsed.data.invoiceNumber !== undefined) updateData.invoiceNumber = parsed.data.invoiceNumber
    if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes

    if (parsed.data.status === CommissionStatus.RECEIVED && !existing.receivedDate) {
      updateData.receivedDate = new Date()
    }

    const earning = await prisma.commissionEarning.update({
      where: { id },
      data: updateData,
      include: {
        application: {
          include: {
            contact: { select: { id: true, name: true } },
            university: { select: { id: true, name: true } },
          },
        },
      },
    })

    return jsonSuccess({ earning })
  }

  const parsed = commissionUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const existing = await prisma.universityCommission.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Commission not found")

  const updateData: Record<string, unknown> = {}
  if (parsed.data.commissionType !== undefined) updateData.commissionType = parsed.data.commissionType
  if (parsed.data.commissionValue !== undefined) updateData.commissionValue = parsed.data.commissionValue
  if (parsed.data.currency !== undefined) updateData.currency = parsed.data.currency
  if (parsed.data.validFrom !== undefined) {
    updateData.validFrom = parsed.data.validFrom ? new Date(parsed.data.validFrom) : null
  }
  if (parsed.data.validTo !== undefined) {
    updateData.validTo = parsed.data.validTo ? new Date(parsed.data.validTo) : null
  }
  if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes
  if (parsed.data.isActive !== undefined) updateData.isActive = parsed.data.isActive

  const commission = await prisma.universityCommission.update({
    where: { id },
    data: updateData,
    include: {
      university: { select: { id: true, name: true } },
      program: { select: { id: true, name: true } },
    },
  })

  return jsonSuccess({ commission })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const id = url.searchParams.get("id")
  const type = url.searchParams.get("type")

  if (!id) return badRequest("ID required")

  if (type === "earning") {
    const existing = await prisma.commissionEarning.findFirst({
      where: { id, workspaceId: auth.workspace.id },
    })
    if (!existing) return notFound("Earning not found")

    await prisma.commissionEarning.delete({ where: { id } })
    return jsonSuccess({ success: true })
  }

  const existing = await prisma.universityCommission.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!existing) return notFound("Commission not found")

  await prisma.universityCommission.update({
    where: { id },
    data: { isActive: false },
  })

  return jsonSuccess({ success: true })
})
