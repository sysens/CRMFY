import crypto from "crypto"

import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { createResetToken, hashPassword } from "@/lib/server/auth"

const CALL_CENTER_PIPELINE_STAGES = [
  { name: "Yangi lid",      color: "#0ea5e9", order: 1, stageType: "normal" as const },
  { name: "Aloqa qilindi",  color: "#6366f1", order: 2, stageType: "normal" as const },
  { name: "Bitimga o'tdi",  color: "#10b981", order: 3, stageType: "won"    as const },
  { name: "Keraksiz",       color: "#94a3b8", order: 4, stageType: "lost"   as const },
]

export interface CreateAdminManagedUserInput {
  email: string
  companyName: string | null
  hasBranches: boolean
}

export interface CreateAdminManagedUserResult {
  userId: string
  magicLinkToken: string
}

export async function createAdminManagedUser(
  input: CreateAdminManagedUserInput,
): Promise<CreateAdminManagedUserResult> {
  const dummyPassword = crypto.randomBytes(32).toString("hex")
  const passwordHash = await hashPassword(dummyPassword)
  const { token, tokenHash, expiresAt } = createResetToken(60)

  const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existingUser = await tx.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    })

    if (existingUser) {
      throw new Error("USER_ALREADY_EXISTS")
    }

    const user = await tx.user.create({
      data: {
        email: input.email,
        name: null,
        passwordHash,
        isAdmin: false,
      },
      select: { id: true },
    })

    const workspace = await tx.workspace.create({
      data: {
        name: input.companyName?.trim() || "My Workspace",
        hasBranches: input.hasBranches,
        trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      },
      select: { id: true },
    })

    const adminRole = await ensureWorkspaceAdminRole(workspace.id, tx)

    await tx.workspaceMember.create({
      data: {
        workspaceId: workspace.id,
        userId: user.id,
        role: "admin",
        customRoleId: adminRole.id,
      },
      select: { id: true },
    })

    // Yangi workspace uchun Call Center voronkasini avtomatik yaratish
    const callCenterPipeline = await tx.pipeline.create({
      data: {
        workspaceId: workspace.id,
        name: "Call Center voronkasi",
      },
      select: { id: true },
    })

    await tx.stage.createMany({
      data: CALL_CENTER_PIPELINE_STAGES.map((stage) => ({
        workspaceId: workspace.id,
        pipelineId: callCenterPipeline.id,
        creatorId: user.id,
        name: stage.name,
        color: stage.color,
        order: stage.order,
        stageType: stage.stageType,
      })),
    })

    await tx.onboardingToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
      select: { id: true },
    })

    return {
      userId: user.id,
      magicLinkToken: token,
    }
  })

  return result
}
