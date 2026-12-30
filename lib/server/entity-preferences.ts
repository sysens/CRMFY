import { Prisma } from "@prisma/client"

import { GENERAL_SERVICE_TYPE_KEY } from "@/lib/service-types"

import { prisma } from "./db"
import { getServiceTypeById, getServiceTypeByKey } from "./service-types"
import { isWorkspaceModuleEnabled } from "./workspace-settings"

type DbClient = Prisma.TransactionClient | typeof prisma

type ServiceTypeContext = {
  id: string
  key: string
  name: string
}

export async function resolveServiceTypeContext(params: {
  workspaceId: string
  serviceTypeId?: string | null
  fallbackServiceTypeId?: string | null
  db?: DbClient
}): Promise<ServiceTypeContext> {
  const { workspaceId, serviceTypeId, fallbackServiceTypeId, db = prisma } = params

  const normalizedServiceTypeId = (serviceTypeId ?? fallbackServiceTypeId ?? "").trim()
  if (normalizedServiceTypeId) {
    const byId = await getServiceTypeById(workspaceId, normalizedServiceTypeId, db)
    if (!byId) {
      throw new Error("service_type_not_found")
    }
    return byId
  }

  const general = await getServiceTypeByKey(workspaceId, GENERAL_SERVICE_TYPE_KEY, db)
  if (!general) {
    throw new Error("service_type_not_found")
  }
  return general
}

function normalizeOptionalId(value?: string | null): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export async function resolveEducationPreference(params: {
  workspaceId: string
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  /** Tahrirlanayotgan yozuvdagi tanlov: keyin nofaol qilingani o'zgarmasa, qolgan maydonlarni saqlashga xalaqit bermaydi */
  current?: { universityId?: string | null; programId?: string | null }
  db?: DbClient
}): Promise<{
  universityId: string | null
  facultyId: string | null
  programId: string | null
}> {
  const {
    workspaceId,
    universityId,
    facultyId,
    programId,
    current,
    db = prisma,
  } = params

  const normalizedUniversityId = normalizeOptionalId(universityId)
  const normalizedFacultyId = normalizeOptionalId(facultyId)
  const normalizedProgramId = normalizeOptionalId(programId)

  if (!normalizedUniversityId && !normalizedFacultyId && !normalizedProgramId) {
    return {
      universityId: null,
      facultyId: null,
      programId: null,
    }
  }

  // "education" moduli o'chiq workspace'da universitet/fakultet/dastur tanlovi
  // e'tiborsiz qoldiriladi (403 emas) — universal CRM'da bu maydonlar mavjud emas.
  if (!(await isWorkspaceModuleEnabled(workspaceId, "education"))) {
    return {
      universityId: null,
      facultyId: null,
      programId: null,
    }
  }

  const [university, faculty, program] = await Promise.all([
    normalizedUniversityId
      ? db.university.findFirst({
          where: { id: normalizedUniversityId, workspaceId },
          select: { id: true, isActive: true },
        })
      : Promise.resolve(null),
    normalizedFacultyId
      ? db.faculty.findFirst({
          where: {
            id: normalizedFacultyId,
            university: { workspaceId },
          },
          select: {
            id: true,
            universityId: true,
          },
        })
      : Promise.resolve(null),
    normalizedProgramId
      ? db.program.findFirst({
          where: {
            id: normalizedProgramId,
            university: { workspaceId },
          },
          select: {
            id: true,
            universityId: true,
            facultyId: true,
            isActive: true,
          },
        })
      : Promise.resolve(null),
  ])

  if (normalizedUniversityId && !university) {
    throw new Error("university_not_found")
  }
  if (normalizedFacultyId && !faculty) {
    throw new Error("faculty_not_found")
  }
  if (normalizedProgramId && !program) {
    throw new Error("program_not_found")
  }
  if (university && !university.isActive && university.id !== current?.universityId) {
    throw new Error("university_inactive")
  }
  if (program && !program.isActive && program.id !== current?.programId) {
    throw new Error("program_inactive")
  }

  const resolvedUniversityId =
    normalizedUniversityId ?? faculty?.universityId ?? program?.universityId ?? null

  if (!resolvedUniversityId) {
    throw new Error("university_not_found")
  }

  if (faculty && faculty.universityId !== resolvedUniversityId) {
    throw new Error("faculty_university_mismatch")
  }

  if (program && program.universityId !== resolvedUniversityId) {
    throw new Error("program_university_mismatch")
  }

  const resolvedFacultyId = normalizedFacultyId ?? program?.facultyId ?? null

  if (program && resolvedFacultyId && program.facultyId !== resolvedFacultyId) {
    throw new Error("program_faculty_mismatch")
  }

  return {
    universityId: resolvedUniversityId,
    facultyId: resolvedFacultyId,
    programId: program?.id ?? null,
  }
}

type EntityPreferenceErrorLike =
  | Error
  | {
      message?: string
    }
  | null
  | undefined

export function getEntityPreferenceErrorMessage(error: EntityPreferenceErrorLike): string {
  const message = error instanceof Error ? error.message : error?.message

  if (!message) {
    return "Invalid entity preference input"
  }

  switch (message) {
    case "service_type_not_found":
      return "Service type not found"
    case "university_not_found":
      return "University not found"
    case "faculty_not_found":
      return "Faculty not found"
    case "program_not_found":
      return "Program not found"
    case "university_inactive":
      return "Selected university is inactive"
    case "program_inactive":
      return "Selected program is inactive"
    case "faculty_university_mismatch":
      return "Selected faculty does not belong to the selected university"
    case "program_university_mismatch":
      return "Selected program does not belong to the selected university"
    case "program_faculty_mismatch":
      return "Selected program does not belong to the selected faculty"
    default:
      return "Invalid entity preference input"
  }
}
