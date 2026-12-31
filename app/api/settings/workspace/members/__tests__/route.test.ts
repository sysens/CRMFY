import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest, NextResponse } from "next/server"

const mockAuth = {
  user: { id: "user-1", email: "owner@gmail.com", name: "Owner", isAdmin: false },
  workspace: { id: "ws-1", name: "O'quv <Markaz>", hasBranches: false, autoAssignLeads: false, structureMode: "FLAT" },
  member: { role: "custom", workspaceId: "ws-1", userId: "user-1", branchId: null, departmentId: null, orgUnitId: null, customRoleId: "role-manager" },
  membership: { role: "custom", workspaceId: "ws-1", userId: "user-1", branchId: null, departmentId: null, orgUnitId: null, customRoleId: "role-manager" },
  session: { id: "sess-1", userId: "user-1", workspaceId: "ws-1", ipAddress: "127.0.0.1", userAgent: "vitest", expiresAt: new Date("2027-01-01") },
  db: {},
}

const mocks = vi.hoisted(() => {
  const prisma = {
    workspaceMember: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      count: vi.fn(),
      findFirstOrThrow: vi.fn(),
    },
    customRole: { findFirst: vi.fn(), deleteMany: vi.fn() },
    orgUnit: { updateMany: vi.fn() },
    utelExtensionMapping: { updateMany: vi.fn() },
    utelAccount: { updateMany: vi.fn() },
    permission: { findMany: vi.fn() },
    user: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    onboardingToken: { deleteMany: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    session: { findMany: vi.fn() },
    branch: { findFirst: vi.fn() },
    department: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  }
  return {
    prisma,
    hasResourceActionForAuth: vi.fn(),
    hasResendConfig: vi.fn(),
    sendEmail: vi.fn(),
    sendWorkspaceEmail: vi.fn(),
    deleteSession: vi.fn(),
    switchWorkspace: vi.fn(),
    createResetToken: vi.fn(),
    recordAuditLog: vi.fn(),
    bumpDashboardCacheVersion: vi.fn(),
    ensureWorkspaceAdminRole: vi.fn(),
    ensureCustomRole: vi.fn(),
    findCustomRoleByName: vi.fn(),
    orgStructureService: {
      getById: vi.fn(),
      getWorkspaceRootOrgUnitId: vi.fn(),
      resolveMembershipOrgUnitId: vi.fn(),
    },
  }
})

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown, params: Record<string, never>) => Promise<NextResponse>) =>
    (req: NextRequest) => handler(req, mockAuth, {}),
}))

vi.mock("@/lib/server/db", () => ({ prisma: mocks.prisma }))

vi.mock("@/lib/server/auth", () => ({
  hashPassword: vi.fn(async () => "hashed-placeholder"),
  createResetToken: mocks.createResetToken,
  deleteSession: mocks.deleteSession,
  switchWorkspace: mocks.switchWorkspace,
}))

vi.mock("@/lib/server/custom-roles", async () => {
  const core = await vi.importActual<typeof import("@/lib/server/custom-roles-core")>("@/lib/server/custom-roles-core")
  return {
    evaluateMemberRemoval: core.evaluateMemberRemoval,
    evaluateMemberRoleChange: core.evaluateMemberRoleChange,
    isAdminRoleName: core.isAdminRoleName,
    isLegacyReservedRoleName: core.isLegacyReservedRoleName,
    ensureWorkspaceAdminRole: mocks.ensureWorkspaceAdminRole,
    ensureCustomRole: mocks.ensureCustomRole,
    findCustomRoleByName: mocks.findCustomRoleByName,
  }
})

vi.mock("@/lib/server/audit-logger", () => ({
  AuditAction: { CREATE: "CREATE", UPDATE: "UPDATE", DELETE: "DELETE" },
  recordAuditLog: mocks.recordAuditLog,
}))

vi.mock("@/lib/server/cache", () => ({ bumpDashboardCacheVersion: mocks.bumpDashboardCacheVersion }))

vi.mock("@/lib/server/email", () => ({
  hasResendConfig: mocks.hasResendConfig,
  sendEmail: mocks.sendEmail,
}))

vi.mock("@/lib/server/workspace-email", () => ({
  sendWorkspaceEmail: mocks.sendWorkspaceEmail,
}))

vi.mock("@/lib/email-validation", () => ({
  EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE: "Domain not allowed",
  isAllowedEmailDomain: () => true,
}))

vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: mocks.hasResourceActionForAuth,
}))

vi.mock("@/lib/server/services", () => ({
  orgStructureService: mocks.orgStructureService,
}))

vi.mock("@/lib/server/app-url", () => ({
  resolveAppUrl: () => "https://app.test",
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const { prisma } = mocks

const TOKEN_CREATED_AT = new Date("2026-12-01T00:00:00.000Z")

function jsonRequest(method: string, body?: unknown, url = "http://localhost:3000/api/settings/workspace/members") {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

function setActorRole(role: "admin" | "custom") {
  prisma.workspaceMember.findUnique.mockImplementation(
    async ({ where }: { where: { workspaceId_userId: { userId: string } } }) => {
      if (where.workspaceId_userId.userId === "user-1") {
        return { id: "m-self", role }
      }
      return null
    }
  )
}

function memberRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "m-new",
    workspaceId: "ws-1",
    userId: "user-new",
    role: "custom",
    customRoleId: "role-op",
    branchId: null,
    departmentId: null,
    orgUnitId: "org-root",
    user: { id: "user-new", email: "new@gmail.com", name: "new" },
    branch: null,
    department: null,
    orgUnit: null,
    customRole: { id: "role-op", name: "Operator", description: null, isDefault: false },
    ...overrides,
  }
}

describe("workspace members route — access control", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => fn(prisma))
    mocks.hasResourceActionForAuth.mockResolvedValue(true)
    mocks.createResetToken.mockReturnValue({ token: "secret-token-123", tokenHash: "hash", expiresAt: new Date("2027-01-01") })
    mocks.hasResendConfig.mockReturnValue(true)
    mocks.sendEmail.mockResolvedValue({ success: true })
    mocks.sendWorkspaceEmail.mockResolvedValue({ success: true, accountId: "smtp-1" })
    mocks.ensureWorkspaceAdminRole.mockResolvedValue({ id: "role-admin", name: "Admin" })
    mocks.findCustomRoleByName.mockResolvedValue(null)
    mocks.orgStructureService.resolveMembershipOrgUnitId.mockResolvedValue("org-root")
    prisma.customRole.findFirst.mockResolvedValue({ id: "role-op", name: "Operator" })
    prisma.user.findUnique.mockResolvedValue(null)
    prisma.user.create.mockResolvedValue({ id: "user-new" })
    prisma.workspaceMember.create.mockResolvedValue(memberRow())
    prisma.workspaceMember.deleteMany.mockResolvedValue({ count: 1 })
    prisma.user.deleteMany.mockResolvedValue({ count: 1 })
    prisma.onboardingToken.deleteMany.mockResolvedValue({ count: 0 })
    prisma.onboardingToken.create.mockResolvedValue({ id: "ot-1", createdAt: TOKEN_CREATED_AT })
    prisma.session.findMany.mockResolvedValue([])
    setActorRole("custom")
  })

  it("does not let a non-admin (members:create) invite someone as admin", async () => {
    const { POST } = await import("@/app/api/settings/workspace/members/route")
    const response = await POST(jsonRequest("POST", { email: "victim@gmail.com", role: { type: "admin" } }))

    expect(response.status).toBe(403)
    expect(prisma.user.create).not.toHaveBeenCalled()
    expect(prisma.workspaceMember.create).not.toHaveBeenCalled()
    expect(mocks.sendEmail).not.toHaveBeenCalled()
  })

  it("never returns the setup token in the response — it is only emailed", async () => {
    const { POST } = await import("@/app/api/settings/workspace/members/route")
    const response = await POST(
      jsonRequest("POST", { email: "new@gmail.com", role: { type: "custom", customRoleId: "role-op" } })
    )
    const text = await response.text()

    expect(response.status).toBe(200)
    expect(text).not.toContain("secret-token-123")
    expect(text).not.toContain("setupLink")
    expect(text).not.toContain("setup-password")
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
    expect(mocks.sendEmail.mock.calls[0][0].to).toBe("new@gmail.com")
    expect(mocks.sendEmail.mock.calls[0][0].html).toContain("https://app.test/setup-password?token=secret-token-123")
    // Mavzu oddiy matn: unda HTML entity ko'rinib qolmasligi kerak, xat tanasida esa nom ekranlanadi
    expect(mocks.sendEmail.mock.calls[0][0].subject).toContain("O'quv <Markaz>")
    expect(mocks.sendEmail.mock.calls[0][0].html).toContain("O&#39;quv &lt;Markaz&gt;")
  })

  it("rolls back the membership and the new user when the invite email fails, so a retry works", async () => {
    mocks.sendEmail.mockResolvedValue({ success: false, error: "provider down" })
    const { POST } = await import("@/app/api/settings/workspace/members/route")
    const response = await POST(
      jsonRequest("POST", { email: "new@gmail.com", role: { type: "custom", customRoleId: "role-op" } })
    )
    const data = await response.json()

    expect(response.status).toBe(502)
    expect(data.code).toBe("INVITE_EMAIL_FAILED")
    expect(JSON.stringify(data)).not.toContain("secret-token-123")
    expect(prisma.workspaceMember.deleteMany).toHaveBeenCalledWith({ where: { id: "m-new" } })
    expect(prisma.user.deleteMany).toHaveBeenCalledWith({ where: { id: "user-new", memberships: { none: {} } } })
  })

  it("removes the role created by the invite when the email fails", async () => {
    mocks.sendEmail.mockResolvedValue({ success: false, error: "provider down" })
    mocks.ensureCustomRole.mockResolvedValue({ id: "role-fresh", name: "Kuryer" })
    const { POST } = await import("@/app/api/settings/workspace/members/route")
    const response = await POST(
      jsonRequest("POST", { email: "new@gmail.com", role: { type: "custom", customRoleName: "Kuryer" } })
    )

    expect(response.status).toBe(502)
    expect(prisma.customRole.deleteMany).toHaveBeenCalledWith({
      where: { id: "role-fresh", members: { none: {} } },
    })
  })

  it("explains an invalid email in Uzbek", async () => {
    const { POST } = await import("@/app/api/settings/workspace/members/route")
    const response = await POST(jsonRequest("POST", { email: "not-an-email", role: { type: "custom" } }))

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe("Email manzili noto'g'ri yozilgan")
  })

  describe("re-inviting a member who never activated the account", () => {
    const setupPendingMember = (actorRole: "admin" | "custom", member = memberRow()) => {
      prisma.user.findUnique.mockResolvedValue({
        id: "user-new",
        email: "new@gmail.com",
        onboardingTokens: [{ usedAt: null }],
        passwordResetTokens: [],
        memberships: [{ workspaceId: "ws-1" }],
      })
      prisma.workspaceMember.findUnique.mockImplementation(
        async ({ where }: { where: { workspaceId_userId: { userId: string } } }) => {
          if (where.workspaceId_userId.userId === "user-1") return { id: "m-self", role: actorRole }
          if (where.workspaceId_userId.userId === "user-new") return member
          return null
        }
      )
    }

    const reinvite = async () => {
      const { POST } = await import("@/app/api/settings/workspace/members/route")
      return POST(
        jsonRequest("POST", {
          email: "new@gmail.com",
          role: { type: "custom", customRoleId: "role-seller" },
          orgUnitId: "org-sales",
        })
      )
    }

    beforeEach(() => {
      prisma.customRole.findFirst.mockResolvedValue({ id: "role-seller", name: "Sotuvchi" })
      mocks.orgStructureService.getById.mockResolvedValue({
        id: "org-sales",
        compatibility: { branchId: null, departmentId: "dep-sales" },
      })
      prisma.workspaceMember.update.mockResolvedValue(memberRow({ customRoleId: "role-seller", orgUnitId: "org-sales" }))
    })

    it("sends a fresh link, revokes the older ones and applies the newly chosen role and department", async () => {
      setupPendingMember("custom")
      const response = await reinvite()
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.invitation).toMatchObject({ emailSent: true, resent: true })
      expect(data.member).toMatchObject({ customRoleId: "role-seller", orgUnitId: "org-sales" })
      expect(prisma.onboardingToken.create).toHaveBeenCalled()
      expect(prisma.onboardingToken.deleteMany).toHaveBeenCalledWith({
        where: { userId: "user-new", usedAt: null, id: { not: "ot-1" }, createdAt: { lte: TOKEN_CREATED_AT } },
      })
      expect(prisma.workspaceMember.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "m-new" },
          data: {
            role: "custom",
            customRoleId: "role-seller",
            branchId: null,
            departmentId: "dep-sales",
            orgUnitId: "org-sales",
          },
        })
      )
      expect(prisma.workspaceMember.create).not.toHaveBeenCalled()
    })

    it("keeps the earlier link and the membership untouched when the email fails", async () => {
      setupPendingMember("custom")
      mocks.sendEmail.mockResolvedValue({ success: false, error: "provider down" })

      expect((await reinvite()).status).toBe(502)
      expect(prisma.onboardingToken.deleteMany.mock.calls).toEqual([[{ where: { id: "ot-1" } }]])
      expect(prisma.workspaceMember.update).not.toHaveBeenCalled()
      expect(prisma.workspaceMember.deleteMany).not.toHaveBeenCalled()
    })

    it("does not let a non-admin take the admin role away from a pending admin", async () => {
      setupPendingMember("custom", memberRow({ role: "admin", customRoleId: "role-admin" }))

      expect((await reinvite()).status).toBe(403)
      expect(mocks.sendEmail).not.toHaveBeenCalled()
      expect(prisma.workspaceMember.update).not.toHaveBeenCalled()
    })
  })

  it("adds an existing activated user and notifies them by email without a setup link", async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: "user-existing",
      email: "existing@gmail.com",
      onboardingTokens: [],
      passwordResetTokens: [],
      memberships: [{ workspaceId: "ws-other" }],
    })

    const { POST } = await import("@/app/api/settings/workspace/members/route")
    const response = await POST(
      jsonRequest("POST", { email: "existing@gmail.com", role: { type: "custom", customRoleId: "role-op" } })
    )

    expect(response.status).toBe(200)
    expect(prisma.user.create).not.toHaveBeenCalled()
    expect(prisma.onboardingToken.create).not.toHaveBeenCalled()
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
    expect(mocks.sendEmail.mock.calls[0][0].html).not.toContain("setup-password")
    expect(mocks.sendEmail.mock.calls[0][0].html).toContain("https://app.test/login")
    expect(mocks.bumpDashboardCacheVersion).toHaveBeenCalledWith("ws-1")
  })

  describe("without Resend", () => {
    const invite = async () => {
      const { POST } = await import("@/app/api/settings/workspace/members/route")
      return POST(jsonRequest("POST", { email: "new@gmail.com", role: { type: "custom", customRoleId: "role-op" } }))
    }

    beforeEach(() => mocks.hasResendConfig.mockReturnValue(false))

    it("sends the invite through the workspace SMTP account", async () => {
      expect((await invite()).status).toBe(200)
      expect(mocks.sendEmail).not.toHaveBeenCalled()
      expect(mocks.sendWorkspaceEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: "ws-1",
          to: "new@gmail.com",
          html: expect.stringContaining("/setup-password?token=secret-token-123"),
        })
      )
      expect(prisma.workspaceMember.deleteMany).not.toHaveBeenCalled()
    })

    it("names the missing settings and rolls back when no email provider is configured", async () => {
      mocks.sendWorkspaceEmail.mockResolvedValue({ success: false, error: "not configured" })

      const response = await invite()
      const data = await response.json()

      expect(response.status).toBe(502)
      expect(data.code).toBe("INVITE_EMAIL_FAILED")
      expect(data.error).toContain("Email SMTP")
      expect(data.error).toContain("RESEND_API_KEY")
      expect(prisma.workspaceMember.deleteMany).toHaveBeenCalledWith({ where: { id: "m-new" } })
    })

    it("never routes the setup link of a user pending in another workspace through this workspace's SMTP", async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: "user-new",
        email: "new@gmail.com",
        onboardingTokens: [{ usedAt: null }],
        passwordResetTokens: [],
        memberships: [{ workspaceId: "ws-other" }],
      })

      expect((await invite()).status).toBe(200)
      expect(prisma.onboardingToken.create).not.toHaveBeenCalled()
      expect(prisma.onboardingToken.deleteMany).not.toHaveBeenCalled()
      expect(mocks.sendWorkspaceEmail.mock.calls[0][0].html).not.toContain("setup-password")
    })
  })

  it("forbids changing your own role", async () => {
    prisma.workspaceMember.findFirst.mockResolvedValue({
      id: "m-self",
      userId: "user-1",
      role: "custom",
      customRoleId: "role-manager",
      branchId: null,
      departmentId: null,
      orgUnitId: null,
    })
    prisma.customRole.findFirst.mockResolvedValue({ id: "role-seller", name: "Sotuvchi" })

    const { PATCH } = await import("@/app/api/settings/workspace/members/route")
    const response = await PATCH(
      jsonRequest("PATCH", { memberId: "m-self", role: { type: "custom", customRoleId: "role-seller" } })
    )

    expect(response.status).toBe(403)
    expect(prisma.workspaceMember.update).not.toHaveBeenCalled()
  })

  it("lets only a workspace admin change their own department", async () => {
    prisma.workspaceMember.findFirst.mockResolvedValue({
      id: "m-self",
      userId: "user-1",
      role: "custom",
      customRoleId: "role-manager",
      branchId: null,
      departmentId: null,
      orgUnitId: "org-sales",
    })
    mocks.orgStructureService.getWorkspaceRootOrgUnitId.mockResolvedValue("org-root")
    prisma.workspaceMember.update.mockResolvedValue(memberRow({ id: "m-self" }))
    const { PATCH } = await import("@/app/api/settings/workspace/members/route")
    const moveToRoot = () => PATCH(jsonRequest("PATCH", { memberId: "m-self", orgUnitId: null }))

    expect((await moveToRoot()).status).toBe(403)
    expect(prisma.workspaceMember.update).not.toHaveBeenCalled()

    setActorRole("admin")
    expect((await moveToRoot()).status).toBe(200)
  })

  it("refreshes the dashboard only when the member's branch changed", async () => {
    setActorRole("admin")
    prisma.workspaceMember.findFirst.mockResolvedValue({
      id: "m-2",
      userId: "user-2",
      role: "custom",
      customRoleId: "role-op",
      branchId: null,
      departmentId: null,
      orgUnitId: null,
    })
    prisma.branch.findFirst.mockResolvedValue({ id: "branch-1" })
    const { PATCH } = await import("@/app/api/settings/workspace/members/route")

    prisma.workspaceMember.update.mockResolvedValue(memberRow({ id: "m-2", branchId: null }))
    expect((await PATCH(jsonRequest("PATCH", { memberId: "m-2", branchId: null }))).status).toBe(200)
    expect(mocks.bumpDashboardCacheVersion).not.toHaveBeenCalled()

    prisma.workspaceMember.update.mockResolvedValue(memberRow({ id: "m-2", branchId: "branch-1" }))
    expect((await PATCH(jsonRequest("PATCH", { memberId: "m-2", branchId: "branch-1" }))).status).toBe(200)
    expect(mocks.bumpDashboardCacheVersion).toHaveBeenCalledWith("ws-1")
  })

  it("forbids a non-admin from promoting another member to admin", async () => {
    prisma.workspaceMember.findFirst.mockResolvedValue({
      id: "m-2",
      userId: "user-2",
      role: "custom",
      customRoleId: "role-op",
      branchId: null,
      departmentId: null,
      orgUnitId: null,
    })

    const { PATCH } = await import("@/app/api/settings/workspace/members/route")
    const response = await PATCH(jsonRequest("PATCH", { memberId: "m-2", role: { type: "admin" } }))

    expect(response.status).toBe(403)
    expect(mocks.ensureWorkspaceAdminRole).not.toHaveBeenCalled()
    expect(prisma.workspaceMember.update).not.toHaveBeenCalled()
  })

  it("lets a workspace admin promote another member to admin", async () => {
    setActorRole("admin")
    prisma.workspaceMember.findFirst.mockResolvedValue({
      id: "m-2",
      userId: "user-2",
      role: "custom",
      customRoleId: "role-op",
      branchId: null,
      departmentId: null,
      orgUnitId: null,
    })
    prisma.workspaceMember.update.mockResolvedValue(memberRow({ id: "m-2", role: "admin", customRoleId: "role-admin" }))

    const { PATCH } = await import("@/app/api/settings/workspace/members/route")
    const response = await PATCH(jsonRequest("PATCH", { memberId: "m-2", role: { type: "admin" } }))

    expect(response.status).toBe(200)
    expect(prisma.workspaceMember.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ role: "admin", customRoleId: "role-admin" }) })
    )
  })

  it("counts a member of a department inside a branch in that branch", async () => {
    setActorRole("admin")
    prisma.workspaceMember.findFirst.mockResolvedValue({
      id: "m-2",
      userId: "user-2",
      role: "custom",
      customRoleId: "role-op",
      branchId: null,
      departmentId: null,
      orgUnitId: "org-root",
    })
    const units: Record<string, object> = {
      "org-sales": { id: "org-sales", type: "DEPARTMENT", parentId: "org-branch", compatibility: { branchId: null, departmentId: "dep-sales" } },
      "org-branch": { id: "org-branch", type: "BRANCH", parentId: "org-root", compatibility: { branchId: "branch-1", departmentId: null } },
    }
    mocks.orgStructureService.getById.mockImplementation(async (_workspaceId: string, id: string) => units[id] ?? null)
    prisma.workspaceMember.update.mockResolvedValue(memberRow({ id: "m-2", branchId: "branch-1" }))

    const { PATCH } = await import("@/app/api/settings/workspace/members/route")
    expect((await PATCH(jsonRequest("PATCH", { memberId: "m-2", orgUnitId: "org-sales" }))).status).toBe(200)
    expect(prisma.workspaceMember.update.mock.calls[0][0].data).toEqual({
      branchId: "branch-1",
      departmentId: "dep-sales",
      orgUnitId: "org-sales",
    })
  })

  it("gives the member's open sessions the new role at once, even if the saved branch and department no longer match", async () => {
    setActorRole("admin")
    prisma.workspaceMember.findFirst.mockResolvedValue({
      id: "m-2",
      userId: "user-2",
      role: "admin",
      customRoleId: "role-admin",
      branchId: "branch-old",
      departmentId: "dep-moved",
      orgUnitId: "org-moved",
    })
    prisma.workspaceMember.count.mockResolvedValue(2)
    prisma.workspaceMember.update.mockResolvedValue(memberRow({ id: "m-2", branchId: "branch-old" }))
    prisma.branch.findFirst.mockResolvedValue({ id: "branch-old" })
    prisma.department.findFirst.mockResolvedValue(null)
    prisma.session.findMany.mockResolvedValue([{ id: "sess-a" }, { id: "sess-b" }])

    const { PATCH } = await import("@/app/api/settings/workspace/members/route")
    const response = await PATCH(jsonRequest("PATCH", { memberId: "m-2", role: { type: "custom", customRoleId: "role-op" } }))

    expect(response.status).toBe(200)
    expect(prisma.session.findMany).toHaveBeenCalledWith({
      where: { userId: "user-2", workspaceId: "ws-1" },
      select: { id: true },
    })
    expect(mocks.switchWorkspace.mock.calls).toEqual([
      ["sess-a", "ws-1", "user-2"],
      ["sess-b", "ws-1", "user-2"],
    ])
  })

  it("returns only id/name/avatar for mention lookups", async () => {
    prisma.workspaceMember.findMany.mockResolvedValue([
      { id: "m-2", userId: "user-2", user: { id: "user-2", name: "Ali", avatarUrl: null } },
    ])

    const { GET } = await import("@/app/api/settings/workspace/members/route")
    const response = await GET(jsonRequest("GET", undefined, "http://localhost:3000/api/settings/workspace/members?purpose=mentions"))
    const data = await response.json()

    expect(response.status).toBe(200)
    const query = prisma.workspaceMember.findMany.mock.calls[0][0]
    expect(query.select.user.select.email).toBeUndefined()
    expect(query.include).toBeUndefined()
    expect(data.members[0]).toEqual({ id: "m-2", userId: "user-2", user: { id: "user-2", name: "Ali", avatarUrl: null } })
  })

  it.each([
    ["deal_owner", "deals"],
    ["lead_owner", "leads"],
  ])("offers only members who can own the record for purpose=%s", async (purpose, resource) => {
    prisma.permission.findMany.mockResolvedValue([{ roleId: "role-seller", role: { name: "Sotuvchi" } }])
    prisma.workspaceMember.findMany.mockResolvedValue([])

    const { GET } = await import("@/app/api/settings/workspace/members/route")
    const response = await GET(jsonRequest("GET", undefined, `http://localhost:3000/api/settings/workspace/members?purpose=${purpose}`))

    expect(response.status).toBe(200)
    expect(prisma.permission.findMany.mock.lastCall?.[0].where.resource).toBe(resource)
    const query = prisma.workspaceMember.findMany.mock.calls[0][0]
    expect(query.where).toEqual({
      workspaceId: "ws-1",
      AND: [{ OR: [{ role: "admin" }, { customRoleId: { in: ["role-seller"] } }] }],
    })
    expect(query.select.user.select.email).toBeUndefined()
  })

  it("still returns emails on the settings list for members:view", async () => {
    prisma.workspaceMember.findMany.mockResolvedValue([memberRow()])

    const { GET } = await import("@/app/api/settings/workspace/members/route")
    const response = await GET(jsonRequest("GET"))
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.members[0].user.email).toBe("new@gmail.com")
  })

  it("invalidates only the removed member's sessions for this workspace", async () => {
    setActorRole("admin")
    prisma.workspaceMember.findFirst.mockResolvedValue({ id: "m-2", role: "custom", userId: "user-2", customRoleId: "role-op" })
    prisma.workspaceMember.delete.mockResolvedValue({ id: "m-2" })
    prisma.session.findMany.mockResolvedValue([{ id: "sess-ws1-a" }, { id: "sess-ws1-b" }])

    const { DELETE } = await import("@/app/api/settings/workspace/members/route")
    const response = await DELETE(
      jsonRequest("DELETE", undefined, "http://localhost:3000/api/settings/workspace/members?id=m-2")
    )

    expect(response.status).toBe(200)
    expect(prisma.session.findMany).toHaveBeenCalledWith({
      where: { userId: "user-2", workspaceId: "ws-1" },
      select: { id: true },
    })
    expect(mocks.deleteSession).toHaveBeenCalledTimes(2)
    expect(mocks.deleteSession).toHaveBeenCalledWith("sess-ws1-a")
    expect(mocks.bumpDashboardCacheVersion).toHaveBeenCalledWith("ws-1")
    // Ochilmagan taklif havolasi ham to'xtaydi, boshqa ish maydoniga taklif qilingan bo'lsa qoladi
    expect(prisma.onboardingToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-2", usedAt: null, user: { memberships: { none: {} } } },
      data: { expiresAt: expect.any(Date) },
    })
    // Olib tashlangan xodim bo'lim rahbari bo'lib qolmaydi
    expect(prisma.orgUnit.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", managerUserId: "user-2" },
      data: { managerUserId: null },
    })
    // Yangi qo'ng'iroqlar ham unga tushmaydi
    expect(prisma.utelExtensionMapping.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", userId: "user-2" },
      data: { userId: null, softphoneEnabled: false },
    })
    expect(prisma.utelAccount.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", defaultOwnerUserId: "user-2" },
      data: { defaultOwnerUserId: null },
    })
  })

  it("does not let a non-admin remove an admin", async () => {
    prisma.workspaceMember.findFirst.mockResolvedValue({ id: "m-2", role: "admin", userId: "user-2", customRoleId: "role-admin" })

    const { DELETE } = await import("@/app/api/settings/workspace/members/route")
    const response = await DELETE(
      jsonRequest("DELETE", undefined, "http://localhost:3000/api/settings/workspace/members?id=m-2")
    )

    expect(response.status).toBe(403)
    expect(prisma.workspaceMember.delete).not.toHaveBeenCalled()
  })

  it("does not let anyone remove themselves, even when another admin exists", async () => {
    setActorRole("admin")
    prisma.workspaceMember.count.mockResolvedValue(2)
    prisma.workspaceMember.findFirst.mockResolvedValue({ id: "m-self", role: "admin", userId: "user-1", customRoleId: "role-admin" })

    const { DELETE } = await import("@/app/api/settings/workspace/members/route")
    const response = await DELETE(
      jsonRequest("DELETE", undefined, "http://localhost:3000/api/settings/workspace/members?id=m-self")
    )

    expect(response.status).toBe(403)
    expect((await response.json()).error).toBe("O'zingizni ish maydonidan olib tashlay olmaysiz")
    expect(prisma.workspaceMember.delete).not.toHaveBeenCalled()
  })
})
