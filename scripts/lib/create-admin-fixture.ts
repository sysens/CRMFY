import { PrismaClient, StageType } from "@prisma/client"
import {
  PrismaClientInitializationError,
  PrismaClientKnownRequestError,
  PrismaClientValidationError,
} from "@prisma/client/runtime/client"
import bcrypt from "bcryptjs"

import { ensureWorkspaceAdminRole } from "../../lib/server/custom-roles-core"
import { createPgAdapter } from "../../lib/server/db/adapter"
import { isDatabaseConnectionFailure } from "../../lib/server/db/connection-errors"
import { Role } from "../../lib/shared/workspace-role"
import {
  type AdminCredentialOptions,
  type ResolvedAdminCredentials,
  resolveAdminCredentials,
} from "./admin-credentials"

export interface AdminFixtureResult {
  userId: string
  email: string
  /** Parol shu ishga tushirishda yozildimi (yangi user yoki ADMIN_RESET_PASSWORD=true). */
  passwordUpdated: boolean
  workspaceId: string
  workspaceName: string
}

export type AdminFixtureOptions = AdminCredentialOptions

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
  if (isDatabaseConnectionFailure(error)) return true

  if (error instanceof PrismaClientKnownRequestError) {
    // Connect errors (wrong password, TLS, no free slots) also arrive here; DIRECT_URL is tried after them.
    return error.code.startsWith("P1") || error.code === "P2037"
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

async function ensureAdminFixtureOnce(
  prisma: PrismaClient,
  credentials: ResolvedAdminCredentials
): Promise<AdminFixtureResult> {
  const name = process.env.ADMIN_NAME || DEFAULT_ADMIN_NAME
  const passwordHash = await bcrypt.hash(credentials.password, 10)
  const existingUser = await prisma.user.findUnique({
    where: { email: credentials.email },
    select: { id: true },
  })

  // Mavjud foydalanuvchining paroli har ishga tushirishda qayta yozilmaydi —
  // faqat ADMIN_RESET_PASSWORD=true bo'lsa (aks holda rotatsiya qilingan parol
  // deploy/seed paytida jim ravishda eski qiymatga qaytib qolardi).
  const user = await prisma.user.upsert({
    where: { email: credentials.email },
    update: {
      isAdmin: true,
      ...(credentials.resetPassword ? { passwordHash } : {}),
    },
    create: {
      email: credentials.email,
      passwordHash,
      name,
      isAdmin: true,
    },
  })
  const passwordUpdated = !existingUser || credentials.resetPassword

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
    email: credentials.email,
    passwordUpdated,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
  }
}

export async function ensureAdminFixture(options: AdminFixtureOptions = {}): Promise<AdminFixtureResult> {
  // Credential'lar DB'ga ulanishdan oldin tekshiriladi (fail fast).
  const credentials = resolveAdminCredentials(process.env, options)
  const datasourceUrls = getBootstrapDatabaseUrls()
  let lastError: Error | null = null

  for (const datasourceUrl of datasourceUrls) {
    const prisma = new PrismaClient({ adapter: createPgAdapter(datasourceUrl) })

    try {
      for (let attempt = 0; attempt < FIXTURE_RETRY_DELAYS_MS.length + 1; attempt++) {
        try {
          return await ensureAdminFixtureOnce(prisma, credentials)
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
