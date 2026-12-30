import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  ensurePipelineScope: vi.fn(),
  hasResourceActionForAuth: vi.fn(async () => true),
  listLeadStages: vi.fn(async (): Promise<unknown[]> => []),
  reorderLeadStages: vi.fn(),
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "u-1" }, workspace: { id: "ws-1" }, membership: { role: "member" } }),
}))
vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth: vi.fn(async () => false),
  hasResourceActionForAuth: mocks.hasResourceActionForAuth,
}))
vi.mock("@/lib/server/lead-stages", () => ({
  ADMIN_ONLY_LEAD_STAGE_IDS: new Set(["UNASSIGNED"]),
  createLeadStage: vi.fn(),
  getLeadStageErrorMessage: vi.fn(),
  listLeadStages: mocks.listLeadStages,
  normalizeLeadStageId: (id: string) => id,
  reorderLeadStages: mocks.reorderLeadStages,
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/audit-logger", () => ({ AuditAction: {}, createAuditLog: vi.fn() }))
vi.mock("@/lib/server/pipeline-scope", () => ({ ensurePipelineScope: mocks.ensurePipelineScope }))

import { POST as reorderPOST } from "@/app/api/leads/stages/reorder/route"
import { GET } from "@/app/api/leads/stages/route"

const getStages = GET as unknown as (req: NextRequest) => Promise<Response>
const reorder = (body: unknown) =>
  (reorderPOST as unknown as (req: NextRequest) => Promise<Response>)(
    new NextRequest("http://localhost/api/leads/stages/reorder", { method: "POST", body: JSON.stringify(body) })
  )

beforeEach(() => vi.clearAllMocks())

it("boshqa bo'lim voronkasining lid bosqichlarini bermaydi", async () => {
  mocks.ensurePipelineScope.mockResolvedValue({ failure: { error: "Forbidden", status: 403 } })
  const response = await getStages(new NextRequest("http://localhost/api/leads/stages?pipelineId=p-other"))
  expect(response.status).toBe(403)
  expect(mocks.listLeadStages).not.toHaveBeenCalled()

  mocks.ensurePipelineScope.mockResolvedValue({ value: { id: "p-1" } })
  expect((await getStages(new NextRequest("http://localhost/api/leads/stages?pipelineId=p-1"))).status).toBe(200)
  // Voronkasiz so'rov — umumiy standart bosqichlar
  expect((await getStages(new NextRequest("http://localhost/api/leads/stages"))).status).toBe(200)
  expect(mocks.ensurePipelineScope).toHaveBeenCalledTimes(2)
})

it("semantik statusning shu voronkadagi ustunini qaytaradi", async () => {
  mocks.ensurePipelineScope.mockResolvedValue({ value: { id: "p-1" } })
  mocks.listLeadStages.mockResolvedValueOnce([
    { id: "stage_new", name: "Yangi lid", isConversion: false },
    { id: "stage_junk", name: "Keraksiz", isConversion: false },
  ])
  const response = await getStages(new NextRequest("http://localhost/api/leads/stages?pipelineId=p-1"))

  expect((await response.json()).statusColumns).toMatchObject({ NEW: "stage_new", JUNK: "stage_junk" })
})

it("ustunlar tartibini faqat ruxsat va voronka doirasida saqlaydi", async () => {
  const body = { pipelineId: "p-1", orderedIds: ["b", "a"] }
  mocks.hasResourceActionForAuth.mockResolvedValueOnce(false)
  expect((await reorder(body)).status).toBe(403)

  mocks.ensurePipelineScope.mockResolvedValue({ failure: { error: "Forbidden", status: 403 } })
  expect((await reorder(body)).status).toBe(403)

  mocks.ensurePipelineScope.mockResolvedValue({ value: { id: "p-1" } })
  expect((await reorder({ ...body, orderedIds: ["a", "a"] })).status).toBe(400)
  expect(mocks.reorderLeadStages).not.toHaveBeenCalled()

  expect((await reorder(body)).status).toBe(200)
  expect(mocks.reorderLeadStages).toHaveBeenCalledWith({ workspaceId: "ws-1", creatorId: "u-1", ...body })
})
