import crypto from "crypto"

import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { createResetToken, hashPassword } from "@/lib/server/auth"
import {
  buildWorkspaceSettingsData,
  ensureIndustryDefaultPipeline,
  type WorkspaceProvisioningInput,
} from "@/lib/server/workspace-provisioning"

export interface CreateAdminManagedUserInput
  extends Pick<WorkspaceProvisioningInput, "industry" | "timezone" | "defaultCurrency"> {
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
      select: { id: true, isAdmin: true, _count: { select: { memberships: true } } },
    })

    // Kompaniyadan chiqarilgan foydalanuvchi bazada qoladi — unga yangi kompaniya va havola beriladi
    if (existingUser && (existingUser.isAdmin || existingUser._count.memberships > 0)) {
      throw new Error("USER_ALREADY_EXISTS")
    }

    if (existingUser) {
      await tx.onboardingToken.deleteMany({ where: { userId: existingUser.id } })
    }

    const user = existingUser ?? await tx.user.create({
      data: {
        email: input.email,
        name: null,
        passwordHash,
        isAdmin: false,
      },
      select: { id: true },
    })

    const settingsData = buildWorkspaceSettingsData(input)
    const workspace = await tx.workspace.create({
      data: {
        name: input.companyName?.trim() || "My Workspace",
        hasBranches: input.hasBranches,
        // Sozlamalardagi "Filiallar" bo'limi shu rejimga qarab ochiladi
        ...(input.hasBranches ? { structureMode: "BRANCH_DEPARTMENT" as const } : {}),
        trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        ...settingsData,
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

    // Call Center (lid) voronkasini PipelineService.listWithDefault bo'limga bog'lab o'zi yaratadi
    await ensureIndustryDefaultPipeline(tx, workspace.id, settingsData.industry)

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
