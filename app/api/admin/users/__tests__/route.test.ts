import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

import { getIndustryPreset } from "@/lib/shared/workspace-modules"

const mocks = vi.hoisted(() => {
  const tx = {
    user: { findUnique: vi.fn(), create: vi.fn() },
    workspace: { create: vi.fn() },
    workspaceMember: { create: vi.fn() },
    pipeline: { count: vi.fn(async () => 0), create: vi.fn() },
    onboardingToken: { create: vi.fn(), deleteMany: vi.fn() },
  }
  return { tx, sendEmail: vi.fn() }
})

vi.mock("@/lib/server/db", () => ({
  prisma: { $transaction: (run: (tx: unknown) => Promise<unknown>) => run(mocks.tx) },
}))
vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({ user: { id: "platform-admin", isAdmin: true } })),
  hashPassword: vi.fn(async () => "hash"),
  createResetToken: vi.fn(() => ({ token: "token-1", tokenHash: "token-hash", expiresAt: new Date(0) })),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/custom-roles", () => ({ ensureWorkspaceAdminRole: vi.fn(async () => ({ id: "role-admin" })) }))
vi.mock("@/lib/server/email", () => ({ sendEmail: mocks.sendEmail }))
vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const { tx } = mocks

async function createCompany(companyName: string, extra: Record<string, unknown> = {}) {
  const { POST } = await import("@/app/api/admin/users/route")
  return POST(
    new NextRequest("http://localhost:3000/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "owner@test.com", companyName, ...extra }),
    })
  )
}

describe("POST /api/admin/users", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tx.user.findUnique.mockResolvedValue(null)
    tx.user.create.mockResolvedValue({ id: "user-new" })
    tx.workspace.create.mockResolvedValue({ id: "ws-new" })
    tx.pipeline.create.mockResolvedValue({ id: "pipeline-new" })
    mocks.sendEmail.mockResolvedValue({ success: true })
  })

  it("stores the company name as typed and escapes it once in the email", async () => {
    const response = await createCompany("  O'zbek Ta'lim & Co ")

    expect(response.status).toBe(200)
    expect(tx.workspace.create.mock.calls[0][0].data.name).toBe("O'zbek Ta'lim & Co")
    expect(mocks.sendEmail.mock.calls[0][0].html).toContain("Salom O&#39;zbek Ta&#39;lim &amp; Co,")
  })

  it("starts the company with the chosen industry, localization, branches and a deals pipeline", async () => {
    await createCompany("Ta'lim markazi", {
      hasBranches: true,
      industry: "education_consulting",
      timezone: "Asia/Tashkent",
      defaultCurrency: "UZS",
    })

    expect(tx.workspace.create.mock.calls[0][0].data).toMatchObject({
      hasBranches: true,
      structureMode: "BRANCH_DEPARTMENT",
      industry: "education_consulting",
      enabledModules: expect.arrayContaining(["education"]),
      timezone: "Asia/Tashkent",
      defaultCurrency: "UZS",
    })
    const preset = getIndustryPreset("education_consulting")
    expect(tx.pipeline.create).toHaveBeenCalledTimes(1)
    expect(tx.pipeline.create.mock.calls[0][0].data).toMatchObject({
      workspaceId: "ws-new",
      name: preset.pipelineName,
      stages: { create: expect.arrayContaining([expect.objectContaining({ name: preset.stages[0].name })]) },
    })
  })

  it("keeps the default structure when the company has no branches", async () => {
    await createCompany("Kompaniya")

    expect(tx.workspace.create.mock.calls[0][0].data).not.toHaveProperty("structureMode")
  })

  it("gives a removed user a new company and link instead of refusing the email", async () => {
    tx.user.findUnique.mockResolvedValue({ id: "user-old", isAdmin: false, _count: { memberships: 0 } })

    const response = await createCompany("Yangi kompaniya")

    expect(response.status).toBe(200)
    expect(tx.user.create).not.toHaveBeenCalled()
    expect(tx.onboardingToken.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-old" } })
    expect(tx.workspaceMember.create.mock.calls[0][0].data).toMatchObject({ workspaceId: "ws-new", userId: "user-old" })
    expect(tx.onboardingToken.create.mock.calls[0][0].data.userId).toBe("user-old")
  })

  it.each([
    ["a member of a company", { id: "user-2", isAdmin: false, _count: { memberships: 1 } }],
    ["a platform admin", { id: "user-3", isAdmin: true, _count: { memberships: 0 } }],
  ])("still refuses the email of %s", async (_label, existingUser) => {
    tx.user.findUnique.mockResolvedValue(existingUser)

    const response = await createCompany("Kompaniya")

    expect(response.status).toBe(400)
    expect(tx.workspace.create).not.toHaveBeenCalled()
  })
})
