import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { buildContactSearchWhere } from "@/lib/server/contact-search"
import { prisma } from "@/lib/server/db"
import { badRequest, forbidden, handleApiError, jsonSuccess } from "@/lib/server/responses"
import { resolveCountry } from "@/lib/shared/countries"
import { ApplicationStatus, VisaAppStatus, type VisaStatus } from "@/lib/shared/prisma-enums"

export const dynamic = "force-dynamic"

const TOP_COUNTRIES_LIMIT = 6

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
    // Faqat workspace admin/root admin uchun ruxsat
    const isAdmin = auth.user.isAdmin || auth.membership?.role === "admin"
    if (!isAdmin) {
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

    // Axlat qutisidagi kontaktlarning arizalari ro'yxatga ham, statistikaga ham kirmaydi
    const activeWhere = { workspaceId, contact: { deletedAt: null } }

    const where = {
      workspaceId,
      contact: { deletedAt: null, ...(ownerId ? { ownerId } : {}), ...(q ? buildContactSearchWhere(q) : {}) },
      ...(status ? { status } : {}),
      ...(universityId ? { universityId } : {}),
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
        where: activeWhere,
        _count: { _all: true },
      }),
      prisma.application.groupBy({
        by: ["universityId"],
        where: activeWhere,
        _count: { _all: true },
      }),
      prisma.university.findMany({
        where: { workspaceId },
        select: { id: true, name: true, country: true },
        orderBy: { name: "asc" },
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
        country: resolveCountry(uni.country).name,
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
          country: uni ? resolveCountry(uni.country).name : "Boshqa",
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
      countryBreakdown: Array.from(countryRows, ([country, count]) => ({ country, count }))
        .sort((left, right) => right.count - left.count)
        .slice(0, TOP_COUNTRIES_LIMIT),
      universities: universities.map((u) => ({ id: u.id, name: u.name, country: u.country })),
    })
  } catch (err) {
    return handleApiError(err, "admin.students.list")
  }
}, { requiredModule: "education" })

async function computeOverviewStats(workspaceId: string) {
  const activeWhere = { workspaceId, contact: { deletedAt: null } }
  const [students, total, accepted, processing, rejected, visaIssued] = await Promise.all([
    prisma.contact.count({ where: { workspaceId, deletedAt: null, applications: { some: {} } } }),
    prisma.application.count({ where: activeWhere }),
    prisma.application.count({
      where: { ...activeWhere, status: { in: [ApplicationStatus.ACCEPTED, ApplicationStatus.ENROLLED] } },
    }),
    prisma.application.count({
      where: {
        ...activeWhere,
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
    prisma.application.count({
      where: { ...activeWhere, status: { in: [ApplicationStatus.REJECTED, ApplicationStatus.CANCELLED] } },
    }),
    // Viza bosqichini xodimlar VisaApplication'da yuritadi, Application.visaStatus'ni hech qaysi ekran yozmaydi
    prisma.application.count({
      where: { ...activeWhere, visaApplication: { status: VisaAppStatus.APPROVED } },
    }),
  ])

  return { students, total, accepted, processing, rejected, visaIssued }
}
