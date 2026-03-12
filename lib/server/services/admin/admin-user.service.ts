import crypto from "crypto"

import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import { ensureWorkspaceAdminRole } from "@/lib/server/custom-roles"
import { createResetToken, hashPassword } from "@/lib/server/auth"

export interface CreateAdminManagedUserInput {
  email: string
  name: string | null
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
        name: input.name,
        passwordHash,
        isAdmin: false,
      },
      select: { id: true },
    })

    const workspace = await tx.workspace.create({
      data: {
        name: input.name ? `${input.name}'s Workspace` : "My Workspace",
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
