import { prisma } from "../db"
import type { WorkspaceRole } from "@/lib/shared/workspace-role"

export interface UserWithMemberships {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  isAdmin: boolean
  createdAt: Date
  memberships: Array<{
    workspaceId: string
    userId: string
    role: WorkspaceRole
    branchId: string | null
    customRoleId: string | null
    customRole?: {
      id: string
      name: string
    } | null
    workspace: {
      id: string
      name: string
      hasBranches: boolean
      createdAt: Date
    }
  }>
}

export interface MembershipWithWorkspace {
  workspaceId: string
  userId: string
  role: WorkspaceRole
  branchId: string | null
  customRoleId: string | null
  customRole?: {
    id: string
    name: string
  } | null
  workspace: {
    id: string
    name: string
    hasBranches: boolean
    createdAt: Date
  }
}

export interface IAuthRepository {
  findUserById(userId: string): Promise<UserWithMemberships | null>
  findUserWithWorkspace(userId: string, workspaceId?: string): Promise<UserWithMemberships | null>
  findMembership(workspaceId: string, userId: string): Promise<MembershipWithWorkspace | null>
}

class PrismaAuthRepository implements IAuthRepository {
  async findUserById(userId: string): Promise<UserWithMemberships | null> {
    return prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          include: {
            workspace: true,
            customRole: {
              select: { id: true, name: true },
            },
          },
        },
      },
    })
  }

  async findUserWithWorkspace(userId: string, workspaceId?: string): Promise<UserWithMemberships | null> {
    return prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          where: workspaceId ? { workspaceId } : undefined,
          include: {
            workspace: true,
            customRole: {
              select: { id: true, name: true },
            },
          },
          take: 1,
        },
      },
    })
  }

  async findMembership(workspaceId: string, userId: string): Promise<MembershipWithWorkspace | null> {
    return prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: {
        workspace: true,
        customRole: {
          select: { id: true, name: true },
        },
      },
    })
  }
}

let authRepositoryInstance: IAuthRepository | null = null

export function getAuthRepository(): IAuthRepository {
  if (!authRepositoryInstance) {
    authRepositoryInstance = new PrismaAuthRepository()
  }
  return authRepositoryInstance
}

export function setAuthRepository(repo: IAuthRepository): void {
  authRepositoryInstance = repo
}

export function resetAuthRepository(): void {
  authRepositoryInstance = null
}
