import { NextRequest } from "next/server"
import { describe, expect, it, vi } from "vitest"

const { getKanbanData, ensurePipelineScope } = vi.hoisted(() => ({
  getKanbanData: vi.fn(async () => ({ statuses: [], leads: [] })),
  ensurePipelineScope: vi.fn(async (): Promise<unknown> => ({ value: { id: "p1" } })),
}))

vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "user_1" }, workspace: { id: "ws_1" }, membership: { role: "member" } }),
}))
vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: vi.fn(async () => true),
  hasPermissionForAuth: vi.fn(async () => false),
}))
vi.mock("@/lib/server/services", () => ({ leadService: { getKanbanData } }))
vi.mock("@/lib/server/pipeline-scope", () => ({ ensurePipelineScope }))

import { GET } from "../route"

const request = GET as unknown as (req: NextRequest) => Promise<Response>

describe("GET /api/leads/kanban", () => {
  it("qidiruv matnini belgilarini o'zgartirmasdan, xodimning o'z lidlari doirasida uzatadi", async () => {
    const params = new URLSearchParams({ pipelineId: "p1", q: " Telegram: Ali (Toshkent) ", leadSourceId: "src_1" })
    await request(new NextRequest(`http://localhost/api/leads/kanban?${params}`))

    expect(getKanbanData).toHaveBeenCalledWith(
      "ws_1",
      "user_1",
      "p1",
      expect.objectContaining({ q: "Telegram: Ali (Toshkent)", leadSourceId: "src_1" })
    )
  })

  it("boshqa bo'lim voronkasining bosqichlarini bermaydi", async () => {
    getKanbanData.mockClear()
    ensurePipelineScope.mockResolvedValueOnce({ failure: { error: "Forbidden", status: 403 } })

    const response = await request(new NextRequest("http://localhost/api/leads/kanban?pipelineId=p-other"))

    expect(response.status).toBe(403)
    expect(getKanbanData).not.toHaveBeenCalled()
  })
})
