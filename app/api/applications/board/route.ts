import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { jsonSuccess, forbidden } from "@/lib/server/responses"
import { pipelineService, orgStructureService } from "@/lib/server/services"
import { APPLICATION_WORKFLOW_STAGE_DEFINITIONS } from "@/lib/shared/application-workflow"
import { isDocumentsDepartmentName } from "@/lib/shared/business-rules"
import { type ApplicationStatus as ApplicationStatusValue } from "@/lib/shared/prisma-enums"

type ApplicationBoardPipelineStage = {
  id: string | null
  name: string
  color: string
  order: number
  stageType: string
}

type ApplicationBoardItem = {
  id: string
  status: ApplicationStatusValue
  notes: string | null
  createdAt: string
  updatedAt: string
  submittedAt: string | null
  acceptedAt: string | null
  contact: {
    id: string
    name: string | null
    email: string | null
    phone: string | null
    avatarUrl: string | null
    randevuRegistrationNumber: string | null
    randevuDocumentNumber: string | null
  }
  university: {
    id: string
    name: string
    city: string
  }
  program: {
    id: string
    name: string
    degree: string
  }
  paymentCount: number
}

async function resolveDocumentsPipeline(
  auth: AuthenticatedContext
): Promise<{
  id: string
  name: string
  stages: ApplicationBoardPipelineStage[]
  orgUnitId: string | null
  departmentId: string | null
} | null> {
  const [snapshot, pipelines] = await Promise.all([
    orgStructureService.listSnapshot(auth.workspace.id),
    pipelineService.listWithDefault(
      auth.workspace.id,
      auth.user.id,
      auth.user.name,
      auth.workspace.name
    ),
  ])

  // Avval aniq belgilangan "applications" voronkasi; bo'lmasa — eski usul:
  // nomi "Hujjatlar" bo'lgan bo'lim voronkasi (orqaga moslik uchun).
  const explicitPipeline = pipelines.find((candidate) => candidate.entityType === "applications") ?? null

  const documentsDepartment = explicitPipeline
    ? null
    : snapshot.flatUnits.find(
        (unit) => unit.type === "DEPARTMENT" && isDocumentsDepartmentName(unit.name)
      )

  if (!explicitPipeline && !documentsDepartment) {
    return null
  }

  const pipeline =
    explicitPipeline ??
    (documentsDepartment
      ? pipelines.find((candidate) => candidate.orgUnitId === documentsDepartment.id) ??
        pipelines.find(
          (candidate) =>
            Boolean(documentsDepartment.compatibility.departmentId) &&
            candidate.departmentId === documentsDepartment.compatibility.departmentId
        ) ??
        null
      : null)

  if (!pipeline) {
    return null
  }

  const stages = await pipelineService.getStages(pipeline.id, auth.workspace.id)

  return {
    id: pipeline.id,
    name: pipeline.name,
    orgUnitId: pipeline.orgUnitId ?? null,
    departmentId: pipeline.departmentId ?? null,
    stages: stages.map((stage) => ({
      id: stage.id,
      name: stage.name,
      color: stage.color ?? "#94a3b8",
      order: stage.order ?? 0,
      stageType: stage.stageType,
    })),
  }
}

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "view"))) {
    return forbidden("Missing permission: applications:view")
  }

  const [pipeline, applications] = await Promise.all([
    resolveDocumentsPipeline(auth),
    auth.db.application.findMany({
      where: { workspaceId: auth.workspace.id, contact: { deletedAt: null } },
      include: {
        contact: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            avatarUrl: true,
            randevuRegistrationNumber: true,
            randevuDocumentNumber: true,
          },
        },
        university: {
          select: {
            id: true,
            name: true,
            city: true,
          },
        },
        program: {
          select: {
            id: true,
            name: true,
            degree: true,
          },
        },
        _count: {
          select: {
            payments: true,
          },
        },
      },
      orderBy: { statusChangedAt: "desc" },
    }),
  ])

  // Bosqichlar holatlar bilan tartib raqami bo'yicha juftlanadi: soni mos kelmasa sarlavhalar siljib ketadi
  const configuredStages =
    pipeline?.stages.length === APPLICATION_WORKFLOW_STAGE_DEFINITIONS.length ? pipeline.stages : []
  const columns = APPLICATION_WORKFLOW_STAGE_DEFINITIONS.map((definition, index) => {
    const configuredStage = configuredStages[index] ?? null

    return {
      status: definition.status,
      title: configuredStage?.name ?? definition.name,
      color: configuredStage?.color ?? definition.color,
      stageType: configuredStage?.stageType ?? definition.stageType,
      pipelineStageId: configuredStage?.id ?? null,
      applications: applications
        .filter((application) => application.status === definition.status)
        .map<ApplicationBoardItem>((application) => ({
          id: application.id,
          status: application.status,
          notes: application.notes,
          createdAt: application.createdAt.toISOString(),
          updatedAt: application.updatedAt.toISOString(),
          statusChangedAt: application.statusChangedAt.toISOString(),
          submittedAt: application.submittedAt?.toISOString() ?? null,
          acceptedAt: application.acceptedAt?.toISOString() ?? null,
          contact: {
            id: application.contact.id,
            name: application.contact.name,
            email: application.contact.email,
            phone: application.contact.phone,
            avatarUrl: application.contact.avatarUrl,
            randevuRegistrationNumber: application.contact.randevuRegistrationNumber,
            randevuDocumentNumber: application.contact.randevuDocumentNumber,
          },
          university: {
            id: application.university.id,
            name: application.university.name,
            city: application.university.city,
          },
          program: {
            id: application.program.id,
            name: application.program.name,
            degree: application.program.degree,
          },
          paymentCount: application._count.payments,
        })),
    }
  })

  return jsonSuccess({
    pipeline: pipeline
      ? {
          id: pipeline.id,
          name: pipeline.name,
          orgUnitId: pipeline.orgUnitId,
          departmentId: pipeline.departmentId,
        }
      : null,
    columns,
  })
}, { requiredModule: "education" })
