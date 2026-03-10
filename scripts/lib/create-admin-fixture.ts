import { PrismaClient, Prisma, Role, StageType } from "@prisma/client"
import bcrypt from "bcryptjs"

import { ensureWorkspaceAdminRole } from "../../lib/server/custom-roles"

export interface AdminFixtureResult {
  email: string
  password: string
  workspaceId: string
  workspaceName: string
}

const ADMIN_EMAIL = "anonymed@duck.com"
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Anonymed1@"
const DEFAULT_ADMIN_NAME = "Admin User"

export async function ensureAdminFixture(): Promise<AdminFixtureResult> {
  const prisma = new PrismaClient()

  try {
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
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
    }
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError ||
      error instanceof Prisma.PrismaClientInitializationError ||
      error instanceof Prisma.PrismaClientValidationError
    ) {
      throw new Error(
        "Database schema is not ready for admin bootstrap. Run bun run migrate:deploy before bun run create-admin."
      )
    }

    throw error
  } finally {
    await prisma.$disconnect()
  }
}
