import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import type { Role } from "@prisma/client"

const workflowCreate = vi.fn()
const workflowUpdate = vi.fn()

const createMockAuth = () => ({
  user: {
    id: "user-1",
    email: "user@example.com",
    name: "User",
    avatarUrl: null,
    isAdmin: false,
    createdAt: new Date(),
  },
  workspace: {
    id: "ws-1",
    name: "Workspace",
    hasBranches: false,
    autoAssignLeads: false,
    createdAt: new Date(),
  },
  member: {
    workspaceId: "ws-1",
    userId: "user-1",
    role: "admin" as Role,
    branchId: null,
    departmentId: null,
    orgUnitId: null,
  },
  session: {
    id: "sess-1",
    userId: "user-1",
    workspaceId: "ws-1",
    ipAddress: "127.0.0.1",
    userAgent: "test",
    expiresAt: new Date(Date.now() + 60_000),
  },
  db: {},
})

vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
}))

vi.mock("@/lib/server/rate-limit", () => ({
  rateLimit: vi.fn(() => Promise.resolve({ isAllowed: true, retryAfter: 0 })),
  getIP: vi.fn(() => "127.0.0.1"),
  resolveRateLimitOnError: vi.fn((strategy: "allow" | "deny" | "memory-fallback") => strategy),
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: vi.fn((handler: (req: NextRequest, auth: ReturnType<typeof createMockAuth>) => Promise<Response>) =>
    async (req: NextRequest) => handler(req, createMockAuth())
  ),
}))

vi.mock("@/lib/server/services/workflow", () => ({
  workflowService: {
    create: workflowCreate,
    update: workflowUpdate,
    list: vi.fn(),
    getById: vi.fn(),
    delete: vi.fn(),
    listExecutions: vi.fn(),
  },
  workflowCreateSchema: {
    safeParse: vi.fn((body: unknown) => {
      const value = body as {
        name?: string
        trigger?: { type?: string }
        isActive?: boolean
        nodes?: unknown[]
      } | null
      if (!value || typeof value.name !== "string" || !value.trigger?.type) {
        return { success: false, error: { flatten: () => ({ fieldErrors: {} }) } }
      }
      return { success: true, data: value }
    }),
  },
  workflowUpdateSchema: {
    safeParse: vi.fn((body: unknown) => ({ success: true, data: body })),
  },
}))

describe("Workflows API", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    workflowCreate.mockResolvedValue({ id: "wf-1" })
    workflowUpdate.mockResolvedValue({ id: "wf-1" })
  })

  it("rejects active workflow creation without nodes", async () => {
    workflowCreate.mockRejectedValueOnce(new Error("Faol workflow uchun kamida bitta qadam bo'lishi kerak"))

    const req = new NextRequest("http://localhost:3000/api/workflows", {
      method: "POST",
      body: JSON.stringify({
        name: "Workflow",
        trigger: { type: "deal_created" },
        isActive: true,
        nodes: [],
      }),
      headers: { "Content-Type": "application/json" },
    })

    const { POST } = await import("@/app/api/workflows/route")
    const response = await POST(req)

    expect(response.status).toBe(400)
  })

  it("rejects workflow node cycles", async () => {
    workflowCreate.mockRejectedValueOnce(new Error("Workflow node o'ziga o'zi bog'lanishi mumkin emas"))

    const req = new NextRequest("http://localhost:3000/api/workflows", {
      method: "POST",
      body: JSON.stringify({
        name: "Workflow",
        trigger: { type: "deal_created" },
        isActive: true,
        nodes: [
          {
            id: "node-1",
            type: "send_notification",
            config: { title: "Test", message: "Hello" },
            position: { x: 0, y: 0 },
            nextNodes: ["node-1"],
          },
        ],
      }),
      headers: { "Content-Type": "application/json" },
    })

    const { POST } = await import("@/app/api/workflows/route")
    const response = await POST(req)

    expect(response.status).toBe(400)
  })

  it("rejects activating workflow with incomplete existing nodes", async () => {
    workflowUpdate.mockRejectedValueOnce(new Error("Email node uchun subject va message majburiy"))

    const req = new NextRequest("http://localhost:3000/api/workflows?id=wf-1", {
      method: "PATCH",
      body: JSON.stringify({ isActive: true }),
      headers: { "Content-Type": "application/json" },
    })

    const { PATCH } = await import("@/app/api/workflows/route")
    const response = await PATCH(req)

    expect(response.status).toBe(400)
  })
})
