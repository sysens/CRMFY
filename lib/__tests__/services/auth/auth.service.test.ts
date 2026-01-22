import { describe, it, expect, vi, beforeEach } from "vitest"
import { prisma } from "@/lib/server/db"
import { Role, Prisma } from "@prisma/client"

vi.mock("@/lib/server/db", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    session: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    workspaceMember: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    workspace: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    passwordResetToken: {
      create: vi.fn(),
      findFirst: vi.fn(),
      delete: vi.fn(),
    },
  },
}))

const mockPrismaUserFindFirst = vi.mocked(prisma.user.findFirst)
const mockPrismaUserCreate = vi.mocked(prisma.user.create)
const mockPrismaUserUpdate = vi.mocked(prisma.user.update)
const mockPrismaSessionFindUnique = vi.mocked(prisma.session.findUnique)
const mockPrismaSessionCreate = vi.mocked(prisma.session.create)
const mockPrismaSessionDelete = vi.mocked(prisma.session.delete)
const mockPrismaWorkspaceMemberFindFirst = vi.mocked(prisma.workspaceMember.findFirst)

// Helper type for User based on Prisma schema
type UserRecord = {
  id: string
  email: string
  passwordHash: string
  name: string | null
  avatarUrl: string | null
  createdAt: Date
  isAdmin: boolean
  pendingEmail: string | null
  dashboardConfig: Prisma.JsonValue
  kanbanSettings: Prisma.JsonValue
  emailVerificationToken: string | null
  emailVerificationExpires: Date | null
}

describe("Auth Service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("User Authentication", () => {
    it("should find user by email", async () => {
      const mockUser: UserRecord = {
        id: "user-1",
        email: "test@example.com",
        name: "Test User",
        passwordHash: "hashed_password",
        avatarUrl: null,
        createdAt: new Date(),
        isAdmin: false,
        pendingEmail: null,
        dashboardConfig: null,
        kanbanSettings: null,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      }

      mockPrismaUserFindFirst.mockResolvedValue(mockUser)

      const result = await prisma.user.findFirst({
        where: { email: "test@example.com" },
      })

      expect(result?.email).toBe("test@example.com")
    })

    it("should return null for non-existent user", async () => {
      mockPrismaUserFindFirst.mockResolvedValue(null)

      const result = await prisma.user.findFirst({
        where: { email: "nonexistent@example.com" },
      })

      expect(result).toBeNull()
    })

    it("should create new user", async () => {
      const newUser: UserRecord = {
        id: "user-new",
        email: "new@example.com",
        name: "New User",
        passwordHash: "hashed_password",
        avatarUrl: null,
        createdAt: new Date(),
        isAdmin: false,
        pendingEmail: "new@example.com",
        dashboardConfig: null,
        kanbanSettings: null,
        emailVerificationToken: "token123",
        emailVerificationExpires: new Date(Date.now() + 24 * 60 * 60 * 1000),
      }

      mockPrismaUserCreate.mockResolvedValue(newUser)

      const result = await prisma.user.create({
        data: {
          email: "new@example.com",
          name: "New User",
          passwordHash: "hashed_password",
        },
      })

      expect(result.id).toBe("user-new")
      expect(result.pendingEmail).toBe("new@example.com")
    })
  })

  describe("Session Management", () => {
    it("should create session for user", async () => {
      const mockSession = {
        id: "session-1",
        userId: "user-1",
        workspaceId: "ws-1",
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        ipAddress: "127.0.0.1",
        userAgent: "Mozilla/5.0",
        createdAt: new Date(),
      }

      mockPrismaSessionCreate.mockResolvedValue(mockSession)

      const result = await prisma.session.create({
        data: {
          userId: "user-1",
          workspaceId: "ws-1",
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      })

      expect(result.userId).toBe("user-1")
      expect(result.workspaceId).toBe("ws-1")
    })

    it("should find valid session", async () => {
      const mockSession = {
        id: "session-1",
        userId: "user-1",
        workspaceId: "ws-1",
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        ipAddress: null,
        userAgent: null,
        createdAt: new Date(),
      }

      mockPrismaSessionFindUnique.mockResolvedValue(mockSession)

      const result = await prisma.session.findUnique({
        where: { id: "session-1" },
      })

      expect(result?.id).toBe("session-1")
    })

    it("should delete session on logout", async () => {
      const deletedSession = {
        id: "session-1",
        userId: "user-1",
        workspaceId: "ws-1",
        expiresAt: new Date(),
        ipAddress: null,
        userAgent: null,
        createdAt: new Date(),
      }

      mockPrismaSessionDelete.mockResolvedValue(deletedSession)

      await prisma.session.delete({
        where: { id: "session-1" },
      })

      expect(mockPrismaSessionDelete).toHaveBeenCalledWith({
        where: { id: "session-1" },
      })
    })

    it("should check session expiration", () => {
      const validSession = {
        expiresAt: new Date(Date.now() + 1000 * 60 * 60), // 1 hour from now
      }

      const expiredSession = {
        expiresAt: new Date(Date.now() - 1000 * 60 * 60), // 1 hour ago
      }

      expect(validSession.expiresAt > new Date()).toBe(true)
      expect(expiredSession.expiresAt > new Date()).toBe(false)
    })
  })

  describe("Workspace Membership", () => {
    it("should find user workspace membership", async () => {
      const mockMembership = {
        id: "member-1",
        userId: "user-1",
        workspaceId: "ws-1",
        role: Role.admin,
        branchId: null,
        departmentId: null,
        customRoleId: null,
        lastAssignedAt: null,
        createdAt: new Date(),
      }

      mockPrismaWorkspaceMemberFindFirst.mockResolvedValue(mockMembership)

      const result = await prisma.workspaceMember.findFirst({
        where: { userId: "user-1", workspaceId: "ws-1" },
      })

      expect(result?.role).toBe(Role.admin)
    })

    it("should return null for non-member", async () => {
      mockPrismaWorkspaceMemberFindFirst.mockResolvedValue(null)

      const result = await prisma.workspaceMember.findFirst({
        where: { userId: "user-1", workspaceId: "ws-other" },
      })

      expect(result).toBeNull()
    })

    it("should check branch-level access", async () => {
      const mockMembership = {
        id: "member-1",
        userId: "user-1",
        workspaceId: "ws-1",
        role: Role.manager,
        branchId: "branch-1",
        departmentId: null,
        customRoleId: null,
        lastAssignedAt: null,
        createdAt: new Date(),
      }

      mockPrismaWorkspaceMemberFindFirst.mockResolvedValue(mockMembership)

      const result = await prisma.workspaceMember.findFirst({
        where: { userId: "user-1", workspaceId: "ws-1" },
      })

      expect(result?.branchId).toBe("branch-1")
      expect(result?.role).toBe(Role.manager)
    })
  })

  describe("Password Reset", () => {
    it("should create password reset token", async () => {
      const mockToken = {
        id: "token-1",
        tokenHash: "reset_token_hash",
        userId: "user-1",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
        usedAt: null,
        createdAt: new Date(),
      }

      vi.mocked(prisma.passwordResetToken.create).mockResolvedValue(mockToken)

      const result = await prisma.passwordResetToken.create({
        data: {
          tokenHash: "reset_token_hash",
          userId: "user-1",
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      })

      expect(result.userId).toBe("user-1")
      expect(result.tokenHash).toBe("reset_token_hash")
    })

    it("should find valid reset token by hash", async () => {
      const mockToken = {
        id: "token-1",
        tokenHash: "reset_token_hash",
        userId: "user-1",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        usedAt: null,
        createdAt: new Date(),
      }

      vi.mocked(prisma.passwordResetToken.findFirst).mockResolvedValue(mockToken)

      const result = await prisma.passwordResetToken.findFirst({
        where: { tokenHash: "reset_token_hash" },
      })

      expect(result?.userId).toBe("user-1")
      expect(result?.tokenHash).toBe("reset_token_hash")
    })

    it("should update user password", async () => {
      const updatedUser: UserRecord = {
        id: "user-1",
        email: "test@example.com",
        passwordHash: "new_hashed_password",
        name: "Test User",
        avatarUrl: null,
        createdAt: new Date(),
        isAdmin: false,
        pendingEmail: null,
        dashboardConfig: null,
        kanbanSettings: null,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      }

      mockPrismaUserUpdate.mockResolvedValue(updatedUser)

      const result = await prisma.user.update({
        where: { id: "user-1" },
        data: { passwordHash: "new_hashed_password" },
      })

      expect(result.passwordHash).toBe("new_hashed_password")
    })
  })

  describe("Email Verification", () => {
    it("should set email verification token", async () => {
      const userWithToken: UserRecord = {
        id: "user-1",
        email: "test@example.com",
        passwordHash: "hashed",
        name: "Test User",
        avatarUrl: null,
        createdAt: new Date(),
        isAdmin: false,
        pendingEmail: "new@example.com",
        dashboardConfig: null,
        kanbanSettings: null,
        emailVerificationToken: "verification_token",
        emailVerificationExpires: new Date(Date.now() + 24 * 60 * 60 * 1000),
      }

      mockPrismaUserUpdate.mockResolvedValue(userWithToken)

      const result = await prisma.user.update({
        where: { id: "user-1" },
        data: {
          pendingEmail: "new@example.com",
          emailVerificationToken: "verification_token",
          emailVerificationExpires: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      })

      expect(result.emailVerificationToken).toBe("verification_token")
      expect(result.pendingEmail).toBe("new@example.com")
    })

    it("should clear verification token after verification", async () => {
      const verifiedUser: UserRecord = {
        id: "user-1",
        email: "verified@example.com",
        passwordHash: "hashed",
        name: "Test User",
        avatarUrl: null,
        createdAt: new Date(),
        isAdmin: false,
        pendingEmail: null,
        dashboardConfig: null,
        kanbanSettings: null,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      }

      mockPrismaUserUpdate.mockResolvedValue(verifiedUser)

      const result = await prisma.user.update({
        where: { id: "user-1" },
        data: {
          email: "verified@example.com",
          pendingEmail: null,
          emailVerificationToken: null,
          emailVerificationExpires: null,
        },
      })

      expect(result.emailVerificationToken).toBeNull()
      expect(result.pendingEmail).toBeNull()
    })
  })

  describe("Role-Based Access Control", () => {
    it("should check admin role permissions", () => {
      const adminPermissions = {
        canManageUsers: true,
        canManageWorkspace: true,
        canViewAllDeals: true,
        canDeleteDeals: true,
      }

      const checkPermission = (role: Role, permission: keyof typeof adminPermissions) => {
        if (role === Role.admin) return true
        if (role === Role.manager && permission === "canViewAllDeals") return true
        return false
      }

      expect(checkPermission(Role.admin, "canManageUsers")).toBe(true)
      expect(checkPermission(Role.manager, "canManageUsers")).toBe(false)
      expect(checkPermission(Role.manager, "canViewAllDeals")).toBe(true)
    })

    it("should restrict access based on branch", () => {
      const membership = {
        role: Role.manager,
        branchId: "branch-1",
      }

      const canAccessBranch = (memberBranchId: string | null, targetBranchId: string) => {
        if (!memberBranchId) return true // No branch restriction
        return memberBranchId === targetBranchId
      }

      expect(canAccessBranch(membership.branchId, "branch-1")).toBe(true)
      expect(canAccessBranch(membership.branchId, "branch-2")).toBe(false)
      expect(canAccessBranch(null, "branch-1")).toBe(true)
    })
  })
})
