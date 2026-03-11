import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

type MockAuthContext = {
  workspace: { id: string }
  membership: { workspaceId: string; userId: string; role: "admin" | "custom"; branchId: null }
  user: { id: string }
}

const validateCsrfTokenMock = vi.fn()
const getAuthMock = vi.fn<() => Promise<MockAuthContext | null>>()
const hasPermissionForAuthMock = vi.fn<(auth: MockAuthContext, permission: string) => Promise<boolean>>()

vi.mock("@/lib/server/csrf", () => ({
  validateCsrfToken: validateCsrfTokenMock,
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: getAuthMock,
}))

vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth: hasPermissionForAuthMock,
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    contact: {
      findMany: vi.fn(() => Promise.resolve([])),
    },
    message: {
      createMany: vi.fn(() => Promise.resolve({ count: 0 })),
    },
  },
}))

describe("bulk contacts message route", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    validateCsrfTokenMock.mockResolvedValue({ valid: true })
    getAuthMock.mockResolvedValue({
      workspace: { id: "ws-1" },
      membership: { workspaceId: "ws-1", userId: "user-1", role: "admin", branchId: null },
      user: { id: "user-1" },
    })
  })

  it("requires inbox:create_all permission", async () => {
    hasPermissionForAuthMock.mockImplementation(async (_auth, permission) => {
      return permission === "contacts:view_all"
    })

    const { POST } = await import("@/app/api/contacts/bulk/message/route")
    const request = new NextRequest("http://localhost:3000/api/contacts/bulk/message", {
      method: "POST",
      body: JSON.stringify({
        contactIds: ["contact-1"],
        text: "hello",
      }),
      headers: {
        "content-type": "application/json",
      },
    })

    const response = await POST(request)
    const data = await response.json()

    expect(response.status).toBe(403)
    expect(data.error).toContain("inbox:create_all")
  })
})
