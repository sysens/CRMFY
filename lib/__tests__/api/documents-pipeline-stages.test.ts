import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

import { APPLICATION_WORKFLOW_STAGE_DEFINITIONS } from "@/lib/shared/application-workflow"

const mocks = vi.hoisted(() => ({
  getById: vi.fn(),
  createStage: vi.fn(),
  getStages: vi.fn(),
  updateStage: vi.fn(),
  assertNameIsFree: vi.fn(),
  StageNameTakenError: class extends Error {
    code = "STAGE_NAME_TAKEN"
  },
  ensureLeadPipelineStages: vi.fn(),
}))

const auth = {
  user: { id: "user-1", name: "Admin" },
  workspace: { id: "ws-1", name: "Workspace" },
  membership: { role: "admin", permissions: [] },
  db: { application: { findMany: vi.fn(async () => []) } },
}

vi.mock("@/lib/server/auth", () => ({ getAuth: vi.fn(async () => auth) }))
vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, context: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, auth),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/pipeline-scope", () => ({ ensurePipelineScope: vi.fn(async () => ({ value: { id: "p-1" } })) }))
vi.mock("@/lib/server/cache", () => ({ invalidateCache: vi.fn() }))
vi.mock("@/lib/server/audit-logger", () => ({ AuditAction: {}, createAuditLog: vi.fn() }))
vi.mock("@/lib/server/lead-stages", () => ({ ensureLeadPipelineStages: mocks.ensureLeadPipelineStages }))
vi.mock("@/lib/server/services/stage/stage.service", () => ({
  APPLICATION_STAGES_LOCKED_MESSAGE: "locked",
  StageNameTakenError: mocks.StageNameTakenError,
}))
vi.mock("@/lib/server/services", () => ({
  pipelineService: {
    getById: mocks.getById,
    createStage: mocks.createStage,
    getNextStageOrder: vi.fn(async () => 5),
    getStages: mocks.getStages,
    listWithDefault: vi.fn(async () => [{ id: "p-docs", name: "Hujjatlar", entityType: "applications", stages: [] }]),
  },
  stageService: { update: mocks.updateStage, assertNameIsFree: mocks.assertNameIsFree },
  orgStructureService: {
    listSnapshot: vi.fn(async () => ({ flatUnits: [] })),
  },
}))

import { GET } from "@/app/api/applications/board/route"
import { POST } from "@/app/api/pipelines/[id]/stages/route"

const getBoard = GET as unknown as (req: NextRequest) => Promise<Response>

function addStage(extra: Record<string, unknown> = {}) {
  return POST(
    new NextRequest("http://localhost/api/pipelines/p-1/stages", {
      method: "POST",
      body: JSON.stringify({ name: "Uchrashuv", color: "#000000", ...extra }),
    }),
    { params: Promise.resolve({ id: "p-1" }) }
  )
}

describe("POST /api/pipelines/:id/stages", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createStage.mockResolvedValue({ id: "s-new" })
    mocks.getStages.mockResolvedValue([])
  })

  it("yangi jarayon bosqichini yakuniy bosqichlardan oldinga qo'yadi", async () => {
    mocks.getById.mockResolvedValue({ id: "p-1", name: "Savdo", entityType: "deals" })
    mocks.getStages.mockResolvedValue([{ stageType: "normal" }, { stageType: "normal" }, { stageType: "won" }, { stageType: "lost" }])
    mocks.updateStage.mockResolvedValue({ id: "s-new", order: 3 })

    expect(await (await addStage()).json()).toEqual({ stage: { id: "s-new", order: 3 } })
    expect(mocks.updateStage).toHaveBeenCalledWith("s-new", "ws-1", { order: 3 })

    // Yakuniy bosqich yoki tartibi aniq berilgan bosqich joyidan siljitilmaydi
    mocks.updateStage.mockClear()
    await addStage({ stageType: "lost" })
    await addStage({ order: 1 })
    expect(mocks.updateStage).not.toHaveBeenCalled()
  })

  it("ariza holatlariga bog'langan voronkaga bosqich qo'shmaydi", async () => {
    mocks.getById.mockResolvedValue({ id: "p-1", name: "Hujjatlar", entityType: "applications" })

    expect((await addStage()).status).toBe(409)
    expect(mocks.createStage).not.toHaveBeenCalled()
  })

  it("shu nomli bosqich bor bo'lsa ikkinchisini yaratmaydi", async () => {
    mocks.getById.mockResolvedValue({ id: "p-1", name: "Savdo", entityType: "deals" })
    mocks.assertNameIsFree.mockRejectedValueOnce(new mocks.StageNameTakenError("Bu nom band"))

    const response = await addStage({ name: " Uchrashuv " })

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: "Bu nom band", code: "STAGE_NAME_TAKEN" })
    expect(mocks.assertNameIsFree).toHaveBeenCalledWith("ws-1", "p-1", "Uchrashuv")
    expect(mocks.createStage).not.toHaveBeenCalled()
  })

  it("lid voronkasida avval standart bosqichlarni saqlaydi", async () => {
    mocks.getById.mockResolvedValue({ id: "p-1", name: "Lidlar", entityType: "leads" })

    expect((await addStage()).status).toBe(200)
    expect(mocks.ensureLeadPipelineStages).toHaveBeenCalledWith("ws-1", "p-1", "user-1")
    expect(mocks.createStage).toHaveBeenCalledTimes(1)
  })
})

describe("GET /api/applications/board", () => {
  async function boardTitles(stageNames: string[]) {
    mocks.getStages.mockResolvedValue(stageNames.map((name, index) => ({ id: `s-${index}`, name, stageType: "normal" })))
    const response = await getBoard(new NextRequest("http://localhost/api/applications/board"))
    const body = JSON.parse(await response.text())
    return (body.columns ?? body.data.columns).map((column: { title: string }) => column.title)
  }
  const defaultNames = APPLICATION_WORKFLOW_STAGE_DEFINITIONS.map((definition) => definition.name)

  it("o'zgartirilgan nomlarni ko'rsatadi", async () => {
    const renamed = defaultNames.map((name) => `${name} (yangi)`)
    expect(await boardTitles(renamed)).toEqual(renamed)
  })

  it("bosqich o'chirilgan yoki qo'shilgan bo'lsa sarlavhalar siljimaydi", async () => {
    expect(await boardTitles(defaultNames.slice(1))).toEqual(defaultNames)
    expect(await boardTitles(["Qo'shimcha", ...defaultNames])).toEqual(defaultNames)
  })
})
