import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { prisma } from "@/lib/server/db"
import { badRequest, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { ApplicationStatus, VisaStatus } from "@/lib/shared/prisma-enums"

export const dynamic = "force-dynamic"

const searchSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().optional(),
  status: z.nativeEnum(ApplicationStatus).optional(),
  universityId: z.string().min(1).optional(),
  ownerId: z.string().min(1).optional(),
})

interface StudentRow {
  id: string
  applicationId: string
  contactId: string
  name: string
  email: string | null
  phone: string | null
  country: string | null
  universityId: string
  universityName: string
  programName: string
  status: ApplicationStatus
  visaStatus: VisaStatus | null
  ownerId: string | null
  ownerName: string | null
  ownerEmail: string | null
  createdAt: string
  updatedAt: string
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    // Admin yoki arizalar bo'yicha barcha talabalarni ko'rish huquqi.
    const isAdmin = auth.membership?.role === "admin"
    const canViewAllApplications = await hasResourceActionForAuth(auth, "applications", "view_all")
    if (!isAdmin && !canViewAllApplications) {
      return forbidden("Faqat administrator ko'ra oladi")
    }

    const url = new URL(req.url)
    const parsed = searchSchema.safeParse(Object.fromEntries(url.searchParams))
    if (!parsed.success) {
      return badRequest("Invalid search params", parsed.error.flatten() as Record<string, unknown>)
    }

    const { page, limit, q, status, universityId, ownerId } = parsed.data
    const workspaceId = auth.workspace.id
    const skip = (page - 1) * limit

    const where = {
      workspaceId,
      ...(status ? { status } : {}),
      ...(universityId ? { universityId } : {}),
      ...(ownerId ? { contact: { ownerId } } : {}),
      ...(q
        ? {
            OR: [
              { contact: { name: { contains: q, mode: "insensitive" as const } } },
              { contact: { email: { contains: q, mode: "insensitive" as const } } },
              { contact: { phone: { contains: q } } },
            ],
          }
        : {}),
    }

    const [stats, total, rows, statusBreakdown, countryBreakdown, universities] = await Promise.all([
      computeOverviewStats(workspaceId),
      prisma.application.count({ where }),
      prisma.application.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip,
        take: limit,
        include: {
          contact: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              owner: { select: { id: true, name: true, email: true } },
            },
          },
          university: { select: { id: true, name: true, country: true } },
          program: { select: { id: true, name: true, degree: true } },
        },
      }),
      prisma.application.groupBy({
        by: ["status"],
        where: { workspaceId },
        _count: { _all: true },
      }),
      prisma.application.groupBy({
        by: ["universityId"],
        where: { workspaceId },
        _count: { _all: true },
        orderBy: { _count: { id: "desc" } },
        take: 6,
      }),
      prisma.university.findMany({
        where: { workspaceId },
        select: { id: true, name: true, country: true },
      }),
    ])

    const universityMap = new Map(universities.map((u) => [u.id, u]))

    const students: StudentRow[] = rows.map((row) => {
      const owner = row.contact.owner
      const uni = row.university
      return {
        id: row.id,
        applicationId: row.id,
        contactId: row.contact.id,
        name: row.contact.name?.trim() || row.contact.email || row.contact.phone || "Noma'lum",
        email: row.contact.email,
        phone: row.contact.phone,
        country: uni?.country ?? null,
        universityId: uni.id,
        universityName: uni.name,
        programName: row.program.name,
        status: row.status,
        visaStatus: row.visaStatus,
        ownerId: owner?.id ?? null,
        ownerName: owner?.name ?? null,
        ownerEmail: owner?.email ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }
    })

    const countryRows = countryBreakdown
      .map((row) => {
        const uni = universityMap.get(row.universityId)
        return {
          country: uni?.country ?? "Boshqa",
          count: row._count._all,
        }
      })
      .reduce<Map<string, number>>((acc, item) => {
        acc.set(item.country, (acc.get(item.country) ?? 0) + item.count)
        return acc
      }, new Map())

    return jsonSuccess({
      students,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      stats,
      statusBreakdown: statusBreakdown.map((row) => ({
        status: row.status,
        count: row._count._all,
      })),
      countryBreakdown: Array.from(countryRows.entries()).map(([country, count]) => ({
        country,
        count,
      })),
      universities: universities.map((u) => ({ id: u.id, name: u.name, country: u.country })),
    })
  } catch (err) {
    return handleApiError(err, "admin.students.list")
  }
})

async function computeOverviewStats(workspaceId: string) {
  const [total, accepted, processing, rejected, visaIssued] = await Promise.all([
    prisma.application.count({ where: { workspaceId } }),
    prisma.application.count({ where: { workspaceId, status: ApplicationStatus.ACCEPTED } }),
    prisma.application.count({
      where: {
        workspaceId,
        status: {
          in: [
            ApplicationStatus.PREPARING,
            ApplicationStatus.DOCUMENTS_COLLECTING,
            ApplicationStatus.SUBMITTED,
            ApplicationStatus.UNDER_REVIEW,
            ApplicationStatus.INTERVIEW_SCHEDULED,
          ],
        },
      },
    }),
    prisma.application.count({ where: { workspaceId, status: ApplicationStatus.REJECTED } }),
    prisma.application.count({
      where: {
        workspaceId,
        visaStatus: VisaStatus.APPROVED,
      },
    }),
  ])

  return { total, accepted, processing, rejected, visaIssued }
}
