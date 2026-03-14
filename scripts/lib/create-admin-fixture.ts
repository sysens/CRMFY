import { PrismaClient, StageType } from "@prisma/client"
import {
  PrismaClientInitializationError,
  PrismaClientKnownRequestError,
  PrismaClientValidationError,
} from "@prisma/client/runtime/library"
import bcrypt from "bcryptjs"

import { ensureWorkspaceAdminRole } from "../../lib/server/custom-roles-core"
import { Role } from "../../lib/shared/workspace-role"

export interface AdminFixtureResult {
  userId: string
  email: string
  password: string
  workspaceId: string
  workspaceName: string
}

const ADMIN_EMAIL = "anonymed@duck.com"
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Anonymed1@"
const DEFAULT_ADMIN_NAME = "Admin User"
const FIXTURE_RETRY_DELAYS_MS = [250, 750, 1500] as const

function getBootstrapDatabaseUrls(): string[] {
  const runtimeUrl = process.env.DATABASE_URL?.trim()
  const directUrl = process.env.DIRECT_URL?.trim()

  return [runtimeUrl, directUrl]
    .filter((candidate): candidate is string => Boolean(candidate && candidate.length > 0))
    .filter((candidate, index, allCandidates) => allCandidates.indexOf(candidate) === index)
}

function isSchemaReadinessError(error: unknown): boolean {
  if (error instanceof PrismaClientKnownRequestError) {
    return error.code === "P2021" || error.code === "P2022"
  }

  if (error instanceof PrismaClientValidationError) {
    return true
  }

  if (error instanceof PrismaClientInitializationError) {
    return /schema|relation|column|table/i.test(error.message)
  }

  if (error instanceof Error) {
    return /column .* does not exist|relation .* does not exist|table .* does not exist/i.test(error.message)
  }

  return false
}

function isTransientBootstrapError(error: unknown): boolean {
  if (error instanceof PrismaClientKnownRequestError) {
    return error.code === "P1001" || error.code === "P1002" || error.code === "P2024"
  }

  if (error instanceof PrismaClientInitializationError) {
    return true
  }

  if (error instanceof Error) {
    return /Unable to check out process from the pool|Timed out fetching a new connection|Can't reach database server|connection.*timeout|ECONNRESET|ETIMEDOUT/i.test(
      error.message
    )
  }

  return false
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

async function ensureAdminFixtureOnce(prisma: PrismaClient): Promise<AdminFixtureResult> {
  const name = process.env.ADMIN_NAME || DEFAULT_ADMIN_NAME
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10)

  const user = await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: {
      passwordHash,
      isAdmin: true,
    },
    create: {
      email: ADMIN_EMAIL,
      passwordHash,
      name,
      isAdmin: true,
    },
  })

  let workspace = await prisma.workspace.findFirst({
    where: { members: { some: { userId: user.id } } },
  })

  if (!workspace) {
    workspace = await prisma.workspace.create({
      data: {
        name: "My Workspace",
        isPaid: true,
      },
    })
  }

  const adminRole = await ensureWorkspaceAdminRole(workspace.id, prisma)

  await prisma.workspaceMember.upsert({
    where: {
      workspaceId_userId: {
        workspaceId: workspace.id,
        userId: user.id,
      },
    },
    update: {
      role: Role.admin,
      customRoleId: adminRole.id,
    },
    create: {
      workspaceId: workspace.id,
      userId: user.id,
      role: Role.admin,
      customRoleId: adminRole.id,
    },
  })

  let pipeline = await prisma.pipeline.findFirst({
    where: { workspaceId: workspace.id, deletedAt: null },
  })

  if (!pipeline) {
    pipeline = await prisma.pipeline.create({
      data: {
        workspaceId: workspace.id,
        name: "Sotuv varonkasi",
      },
    })

    const stages: ReadonlyArray<{
      name: string
      color: string
      order: number
      stageType: StageType
    }> = [
      { name: "Yangi", color: "#3B82F6", order: 0, stageType: StageType.normal },
      { name: "Aloqa qilindi", color: "#F59E0B", order: 1, stageType: StageType.normal },
      { name: "Muzokara jarayonida", color: "#8B5CF6", order: 3, stageType: StageType.normal },
      { name: "Yopildi (Muvaffaqiyatli)", color: "#10B981", order: 4, stageType: StageType.won },
      { name: "Yopildi (Rad etildi)", color: "#EF4444", order: 5, stageType: StageType.lost },
    ]

    for (const stage of stages) {
      await prisma.stage.create({
        data: {
          workspaceId: workspace.id,
          pipelineId: pipeline.id,
          creatorId: user.id,
          ...stage,
        },
      })
    }
  }

  return {
    userId: user.id,
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
  }
}

export async function ensureAdminFixture(): Promise<AdminFixtureResult> {
  const datasourceUrls = getBootstrapDatabaseUrls()
  let lastError: Error | null = null

  for (const datasourceUrl of datasourceUrls) {
    const prisma = new PrismaClient({ datasourceUrl })

    try {
      for (let attempt = 0; attempt < FIXTURE_RETRY_DELAYS_MS.length + 1; attempt++) {
        try {
          return await ensureAdminFixtureOnce(prisma)
        } catch (error) {
          if (isSchemaReadinessError(error)) {
            throw new Error(
              "Database schema is not ready for admin bootstrap. Run bun run migrate:deploy before bun run create-admin."
            )
          }

          if (!isTransientBootstrapError(error)) {
            throw error
          }

          lastError = error instanceof Error ? error : new Error("Admin fixture bootstrap failed")
          if (attempt === FIXTURE_RETRY_DELAYS_MS.length) {
            break
          }
          await sleep(FIXTURE_RETRY_DELAYS_MS[attempt]!)
        }
      }
    } finally {
      await prisma.$disconnect()
    }
  }

  throw lastError ?? new Error("Admin fixture bootstrap failed")
}
