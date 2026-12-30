import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

import { decryptWebformWebhookSecret, encryptWebformWebhookSecret } from "@/lib/server/webforms/webhook-auth"

const mocks = vi.hoisted(() => ({
  getAuth: vi.fn(),
  validateCsrfToken: vi.fn(),
  hasResourceActionForAuth: vi.fn(),
  hasPermissionForAuth: vi.fn(),
  recordAuditLog: vi.fn(),
  granted: new Set<string>(),
  prisma: {
    webform: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    webformSubmission: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
    pipeline: { findFirst: vi.fn() },
    stage: { findFirst: vi.fn() },
  },
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: mocks.getAuth,
}))

vi.mock("@/lib/server/csrf", () => ({
  validateCsrfToken: mocks.validateCsrfToken,
  isMutatingMethod: (method: string) => ["POST", "PUT", "PATCH", "DELETE"].includes(method.toUpperCase()),
}))

vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: mocks.hasResourceActionForAuth,
  hasPermissionForAuth: mocks.hasPermissionForAuth,
}))

vi.mock("@/lib/server/audit-logger", () => ({
  recordAuditLog: mocks.recordAuditLog,
}))

vi.mock("@/lib/server/workspace-settings", () => ({
  isWorkspaceModuleEnabled: vi.fn(async () => true),
  getWorkspaceSettings: vi.fn(),
}))

vi.mock("@/lib/server/app-url", () => ({
  getAppUrlBase: vi.fn(() => "https://crm.example.uz"),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: mocks.prisma,
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: { workspaceId: string }, fn: () => Promise<Response>) => fn()),
}))

const STORED_SECRET = encryptWebformWebhookSecret("existing-plain-secret")

function storedWebform(overrides: Record<string, unknown> = {}) {
  return {
    id: "wf_1",
    workspaceId: "ws_1",
    name: "Sayt formasi",
    pipelineId: "pipe_1",
    stageId: "stage_1",
    fieldsJson: [{ key: "name", label: "Ism", type: "text", required: true }],
    enabled: true,
    webhookEnabled: true,
    webhookSecret: STORED_SECRET,
    successRedirectUrl: null,
    deletedAt: null,
    createdAt: new Date("2026-10-01T00:00:00.000Z"),
    pipeline: { id: "pipe_1", name: "Sotuv" },
    stage: { id: "stage_1", name: "Yangi" },
    _count: { submissions: 3 },
    ...overrides,
  }
}

function grant(...permissions: string[]) {
  mocks.granted.clear()
  for (const permission of permissions) mocks.granted.add(permission)
}

function jsonRequest(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

const idContext = { params: Promise.resolve({ id: "wf_1" }) }

// Route modullarini sovuq import qilish sekin mashinalarda 5s default timeout'dan oshadi.
beforeAll(async () => {
  await import("../route")
  await import("../[id]/route")
  await import("../[id]/webhook-secret/route")
  await import("../[id]/submissions/route")
}, 60_000)

beforeEach(() => {
  vi.clearAllMocks()
  grant("settings:view")
  mocks.getAuth.mockResolvedValue({
    user: { id: "user_1" },
    workspace: { id: "ws_1" },
    membership: { role: "custom", workspaceId: "ws_1", userId: "user_1" },
  })
  mocks.validateCsrfToken.mockResolvedValue({ valid: true })
  mocks.hasResourceActionForAuth.mockImplementation(
    async (_auth: unknown, resource: string, action: string) => mocks.granted.has(`${resource}:${action}`)
  )
  mocks.hasPermissionForAuth.mockResolvedValue(false)
  mocks.prisma.webform.findMany.mockResolvedValue([storedWebform()])
  mocks.prisma.webform.findFirst.mockResolvedValue(storedWebform())
  mocks.prisma.webform.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
    storedWebform(data)
  )
  mocks.prisma.webform.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
    storedWebform({ ...data, id: "wf_new" })
  )
  mocks.prisma.pipeline.findFirst.mockResolvedValue({ id: "pipe_1" })
  mocks.prisma.stage.findFirst.mockResolvedValue({ id: "stage_1" })
  mocks.prisma.webformSubmission.findMany.mockResolvedValue([{ id: "sub_1" }])
  mocks.prisma.webformSubmission.count.mockResolvedValue(41)
})

describe("GET /api/webforms", () => {
  it("allows settings:view users and never returns the webhook secret", async () => {
    const { GET } = await import("../route")

    const response = await GET(new NextRequest("http://localhost:3000/api/webforms"))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.permissions).toEqual({ canEdit: false })
    expect(body.webforms[0]).toMatchObject({ id: "wf_1", hasWebhookSecret: true, webhookEnabled: true })
    expect(body.webforms[0]).not.toHaveProperty("webhookSecret")
    expect(JSON.stringify(body)).not.toContain(STORED_SECRET)
  })

  it("forbids users without settings:view", async () => {
    grant()
    const { GET } = await import("../route")

    const response = await GET(new NextRequest("http://localhost:3000/api/webforms"))

    expect(response.status).toBe(403)
    expect(mocks.prisma.webform.findMany).not.toHaveBeenCalled()
  })
})

describe("POST /api/webforms", () => {
  it("requires settings:edit", async () => {
    const { POST } = await import("../route")

    const response = await POST(
      jsonRequest("http://localhost:3000/api/webforms", "POST", { name: "A", pipelineId: "pipe_1", stageId: "stage_1" })
    )

    expect(response.status).toBe(403)
    expect(mocks.prisma.webform.create).not.toHaveBeenCalled()
  })

  it("generates an encrypted secret when created with the webhook enabled", async () => {
    grant("settings:view", "settings:edit")
    const { POST } = await import("../route")

    const response = await POST(
      jsonRequest("http://localhost:3000/api/webforms", "POST", {
        name: "A",
        pipelineId: "pipe_1",
        stageId: "stage_1",
        webhookEnabled: true,
        successRedirectUrl: "https://shop.example.uz/rahmat",
      })
    )
    const body = await response.json()

    expect(response.status).toBe(201)
    const createData = mocks.prisma.webform.create.mock.calls[0]?.[0]?.data as Record<string, unknown>
    expect(createData.webhookEnabled).toBe(true)
    expect(createData.successRedirectUrl).toBe("https://shop.example.uz/rahmat")
    expect(typeof body.webhookSecret).toBe("string")
    expect(createData.webhookSecret).not.toBe(body.webhookSecret)
    expect(decryptWebformWebhookSecret(createData.webhookSecret as string)).toBe(body.webhookSecret)
    expect(body.webform).not.toHaveProperty("webhookSecret")
  })

  it("does not accept a deleted pipeline or stage", async () => {
    grant("settings:view", "settings:edit")
    const { POST } = await import("../route")
    const create = () =>
      POST(jsonRequest("http://localhost:3000/api/webforms", "POST", { name: "A", pipelineId: "pipe_1", stageId: "stage_1" }))

    await create()
    const live = expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) })
    expect(mocks.prisma.pipeline.findFirst).toHaveBeenCalledWith(live)
    expect(mocks.prisma.stage.findFirst).toHaveBeenCalledWith(live)

    mocks.prisma.stage.findFirst.mockResolvedValue(null)
    expect((await create()).status).toBe(404)
    expect(mocks.prisma.webform.create).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["a won stage", { id: "stage_won", name: "To'ladi", stageType: "won" }],
    ["a lost stage", { id: "stage_lost", name: "Rad etdi", stageType: "lost" }],
    // Standart ustun bazada "normal" turi bilan saqlanadi
    ["the default converted column", { id: "__lead_stage__:ws_1:CONVERTED", name: "Bitimga o'tdi", stageType: "normal" }],
  ])("does not let a form point at %s", async (_name, stage) => {
    grant("settings:view", "settings:edit")
    mocks.prisma.stage.findFirst.mockResolvedValue(stage)
    const { POST } = await import("../route")
    const { PUT } = await import("../[id]/route")

    const created = await POST(
      jsonRequest("http://localhost:3000/api/webforms", "POST", { name: "A", pipelineId: "pipe_1", stageId: stage.id })
    )
    const updated = await PUT(
      jsonRequest("http://localhost:3000/api/webforms/wf_1", "PUT", { stageId: stage.id }),
      idContext
    )

    expect([created.status, updated.status]).toEqual([400, 400])
    expect(mocks.prisma.webform.create).not.toHaveBeenCalled()
    expect(mocks.prisma.webform.update).not.toHaveBeenCalled()
  })

  it("rejects non-http success redirect URLs", async () => {
    grant("settings:view", "settings:edit")
    const { POST } = await import("../route")

    const response = await POST(
      jsonRequest("http://localhost:3000/api/webforms", "POST", {
        name: "A",
        pipelineId: "pipe_1",
        stageId: "stage_1",
        successRedirectUrl: "javascript:alert(1)",
      })
    )

    expect(response.status).toBe(400)
  })
})

describe("/api/webforms/[id]", () => {
  it("GET works with settings:view and hides the secret", async () => {
    const { GET } = await import("../[id]/route")

    const response = await GET(new NextRequest("http://localhost:3000/api/webforms/wf_1"), idContext)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.webhookUrl).toBe("https://crm.example.uz/api/public/webforms/wf_1/webhook")
    expect(body.webform).not.toHaveProperty("webhookSecret")
    expect(body.webform.hasWebhookSecret).toBe(true)
  })

  it("PUT requires settings:edit", async () => {
    const { PUT } = await import("../[id]/route")

    const response = await PUT(
      jsonRequest("http://localhost:3000/api/webforms/wf_1", "PUT", { name: "B" }),
      idContext
    )

    expect(response.status).toBe(403)
    expect(mocks.prisma.webform.update).not.toHaveBeenCalled()
  })

  it("PUT enabling the webhook without a secret generates one", async () => {
    grant("settings:view", "settings:edit")
    mocks.prisma.webform.findFirst.mockResolvedValue(storedWebform({ webhookEnabled: false, webhookSecret: null }))
    const { PUT } = await import("../[id]/route")

    const response = await PUT(
      jsonRequest("http://localhost:3000/api/webforms/wf_1", "PUT", { webhookEnabled: true }),
      idContext
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    const updateData = mocks.prisma.webform.update.mock.calls[0]?.[0]?.data as Record<string, unknown>
    expect(updateData.webhookEnabled).toBe(true)
    expect(decryptWebformWebhookSecret(updateData.webhookSecret as string)).toBe(body.webhookSecret)
    expect(body.webform).not.toHaveProperty("webhookSecret")
  })

  it("PUT does not silently switch an already-enabled legacy form to signed mode", async () => {
    grant("settings:view", "settings:edit")
    mocks.prisma.webform.findFirst.mockResolvedValue(storedWebform({ webhookEnabled: true, webhookSecret: null }))
    const { PUT } = await import("../[id]/route")

    const response = await PUT(
      jsonRequest("http://localhost:3000/api/webforms/wf_1", "PUT", { name: "Yangi nom", webhookEnabled: true }),
      idContext
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    const updateData = mocks.prisma.webform.update.mock.calls[0]?.[0]?.data as Record<string, unknown>
    expect(updateData).not.toHaveProperty("webhookSecret")
    expect(body).not.toHaveProperty("webhookSecret")
  })

  it("PUT keeps an existing secret when re-enabling", async () => {
    grant("settings:view", "settings:edit")
    const { PUT } = await import("../[id]/route")

    const response = await PUT(
      jsonRequest("http://localhost:3000/api/webforms/wf_1", "PUT", { webhookEnabled: true, successRedirectUrl: "" }),
      idContext
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    const updateData = mocks.prisma.webform.update.mock.calls[0]?.[0]?.data as Record<string, unknown>
    expect(updateData).not.toHaveProperty("webhookSecret")
    expect(updateData.successRedirectUrl).toBeNull()
    expect(body).not.toHaveProperty("webhookSecret")
  })

  it("DELETE requires settings:edit", async () => {
    const { DELETE } = await import("../[id]/route")

    const response = await DELETE(jsonRequest("http://localhost:3000/api/webforms/wf_1", "DELETE"), idContext)

    expect(response.status).toBe(403)
    expect(mocks.prisma.webform.update).not.toHaveBeenCalled()
  })
})

describe("/api/webforms/[id]/webhook-secret", () => {
  it("does not reveal the secret to settings:view-only users", async () => {
    const { GET } = await import("../[id]/webhook-secret/route")

    const response = await GET(new NextRequest("http://localhost:3000/api/webforms/wf_1/webhook-secret"), idContext)

    expect(response.status).toBe(403)
  })

  it("reveals the decrypted secret to settings:edit users", async () => {
    grant("settings:view", "settings:edit")
    const { GET } = await import("../[id]/webhook-secret/route")

    const response = await GET(new NextRequest("http://localhost:3000/api/webforms/wf_1/webhook-secret"), idContext)

    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ webhookSecret: "existing-plain-secret" })
  })

  it("regenerates the secret (settings:edit + CSRF)", async () => {
    grant("settings:view", "settings:edit")
    const { POST } = await import("../[id]/webhook-secret/route")

    const response = await POST(jsonRequest("http://localhost:3000/api/webforms/wf_1/webhook-secret", "POST"), idContext)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.webhookSecret).not.toBe("existing-plain-secret")
    const updateData = mocks.prisma.webform.update.mock.calls[0]?.[0]?.data as Record<string, unknown>
    expect(decryptWebformWebhookSecret(updateData.webhookSecret as string)).toBe(body.webhookSecret)
    expect(mocks.recordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "webform.webhook_secret.regenerate" })
    )
  })

  it("rejects regeneration with an invalid CSRF token", async () => {
    grant("settings:view", "settings:edit")
    mocks.validateCsrfToken.mockResolvedValue({ valid: false })
    const { POST } = await import("../[id]/webhook-secret/route")

    const response = await POST(jsonRequest("http://localhost:3000/api/webforms/wf_1/webhook-secret", "POST"), idContext)

    expect(response.status).toBe(403)
    expect(mocks.prisma.webform.update).not.toHaveBeenCalled()
  })
})

describe("GET /api/webforms/[id]/submissions", () => {
  it("requires settings:view", async () => {
    grant()
    const { GET } = await import("../[id]/submissions/route")

    const response = await GET(new NextRequest("http://localhost:3000/api/webforms/wf_1/submissions"), idContext)

    expect(response.status).toBe(403)
    expect(mocks.prisma.webformSubmission.findMany).not.toHaveBeenCalled()
  })

  it.each(["page=abc", "page=0", "page=1.5", "limit=1000", "limit=-1"])(
    "returns 400 for invalid pagination (%s)",
    async (query) => {
      const { GET } = await import("../[id]/submissions/route")

      const response = await GET(
        new NextRequest(`http://localhost:3000/api/webforms/wf_1/submissions?${query}`),
        idContext
      )

      expect(response.status).toBe(400)
      expect(mocks.prisma.webformSubmission.findMany).not.toHaveBeenCalled()
    }
  )

  it("paginates with defaults and validated values", async () => {
    const { GET } = await import("../[id]/submissions/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/webforms/wf_1/submissions?page=3&limit=10"),
      idContext
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(mocks.prisma.webformSubmission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { webformId: "wf_1", workspaceId: "ws_1" },
        skip: 20,
        take: 10,
      })
    )
    expect(body.pagination).toEqual({ page: 3, limit: 10, total: 41, totalPages: 5 })

    await GET(new NextRequest("http://localhost:3000/api/webforms/wf_1/submissions"), idContext)
    expect(mocks.prisma.webformSubmission.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ skip: 0, take: 20 })
    )
  })
})
