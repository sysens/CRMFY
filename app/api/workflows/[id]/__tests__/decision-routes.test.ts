import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

import { WorkflowServiceError } from "@/lib/server/services/workflow/workflow.errors"

type DecisionAuthContext = {
  workspace: { id: string }
  user: { id: string }
  membership: { role: string }
  member: { role: string }
}

let currentAuth: DecisionAuthContext

const approve = vi.fn()
const reject = vi.fn()
const submitForm = vi.fn()
const recordAuditLog = vi.fn()

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (
    handler: (request: NextRequest, auth: DecisionAuthContext, params: { id: string }) => Promise<Response>,
  ) => {
    return async (request: NextRequest, context: { params: Promise<{ id: string }> }) =>
      handler(request, currentAuth, await context.params)
  },
}))

vi.mock("@/lib/server/audit-logger", () => ({
  recordAuditLog,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock("@/lib/server/services/workflow", async () => {
  const schemas = await import("@/lib/server/services/workflow/workflow.schemas")
  return {
    ...schemas,
    workflowService: { approve, reject, submitForm },
  }
})

function jsonRequest(path: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  })
}

const routeContext = { params: Promise.resolve({ id: "wf-1" }) }

describe("workflow decision routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentAuth = {
      workspace: { id: "ws-1" },
      user: { id: "user-1" },
      membership: { role: "custom" },
      member: { role: "custom" },
    }
    approve.mockResolvedValue({ id: "exec-1" })
    reject.mockResolvedValue({ id: "exec-1" })
    submitForm.mockResolvedValue({ id: "exec-1" })
    recordAuditLog.mockResolvedValue(null)
  })

  it("passes the acting user (non-admin) to the service and records an audit log", async () => {
    const { POST } = await import("@/app/api/workflows/[id]/approve/route")
    const response = await POST(jsonRequest("/api/workflows/wf-1/approve", { approvalId: "approval-1", note: "ok" }), routeContext)

    expect(response.status).toBe(200)
    expect(approve).toHaveBeenCalledWith("ws-1", "wf-1", "approval-1", "ok", {
      userId: "user-1",
      isWorkspaceAdmin: false,
    })
    expect(recordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        userId: "user-1",
        action: "workflow.approval.approved",
        entityId: "approval-1",
      })
    )
  })

  it("marks workspace admins as such", async () => {
    currentAuth = { ...currentAuth, membership: { role: "admin" }, member: { role: "admin" } }

    const { POST } = await import("@/app/api/workflows/[id]/reject/route")
    const response = await POST(jsonRequest("/api/workflows/wf-1/reject", { approvalId: "approval-1" }), routeContext)

    expect(response.status).toBe(200)
    expect(reject).toHaveBeenCalledWith("ws-1", "wf-1", "approval-1", null, {
      userId: "user-1",
      isWorkspaceAdmin: true,
    })
  })

  it.each([
    [403, "Ruxsat yo'q"],
    [404, "Approval topilmadi"],
    [409, "Bu so'rov allaqachon hal qilingan"],
  ] as const)("maps WorkflowServiceError %s to the HTTP status", async (status, message) => {
    approve.mockRejectedValueOnce(new WorkflowServiceError(status, message))

    const { POST } = await import("@/app/api/workflows/[id]/approve/route")
    const response = await POST(jsonRequest("/api/workflows/wf-1/approve", { approvalId: "approval-1" }), routeContext)

    expect(response.status).toBe(status)
    await expect(response.json()).resolves.toMatchObject({ error: message })
    expect(recordAuditLog).not.toHaveBeenCalled()
  })

  it("rethrows unexpected errors to the global handler instead of leaking them as 4xx", async () => {
    approve.mockRejectedValueOnce(new Error("db down"))

    const { POST } = await import("@/app/api/workflows/[id]/approve/route")
    await expect(
      POST(jsonRequest("/api/workflows/wf-1/approve", { approvalId: "approval-1" }), routeContext)
    ).rejects.toThrow("db down")
  })

  it("passes the acting user to submitForm and maps a double submit to 409", async () => {
    const { POST } = await import("@/app/api/workflows/[id]/submit-form/route")

    const ok = await POST(
      jsonRequest("/api/workflows/wf-1/submit-form", { formRequestId: "form-1", submission: { choice: "yes" } }),
      routeContext
    )
    expect(ok.status).toBe(200)
    expect(submitForm).toHaveBeenCalledWith("ws-1", "wf-1", "form-1", { choice: "yes" }, {
      userId: "user-1",
      isWorkspaceAdmin: false,
    })

    submitForm.mockRejectedValueOnce(new WorkflowServiceError(409, "Bu so'rov allaqachon hal qilingan"))
    const duplicate = await POST(
      jsonRequest("/api/workflows/wf-1/submit-form", { formRequestId: "form-1", submission: { choice: "yes" } }),
      routeContext
    )
    expect(duplicate.status).toBe(409)
  })

  it("rejects an invalid body with 400 before calling the service", async () => {
    const { POST } = await import("@/app/api/workflows/[id]/approve/route")
    const response = await POST(jsonRequest("/api/workflows/wf-1/approve", { note: "missing id" }), routeContext)

    expect(response.status).toBe(400)
    expect(approve).not.toHaveBeenCalled()
  })
})
