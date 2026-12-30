import { beforeEach, describe, expect, it, vi } from "vitest"

const createMock = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    pipeline: {
      create: createMock,
    },
    stage: {
      create: vi.fn(),
      createMany: vi.fn(),
    },
  },
}))

// audit-logger orqali Redis yuklanmasin
vi.mock("@/lib/server/rate-limit", () => ({ getIP: vi.fn() }))

describe("pipeline.repository", () => {
  beforeEach(() => {
    createMock.mockReset()
    createMock.mockResolvedValue({
      id: "pipeline-1",
      workspaceId: "ws-1",
      name: "Main Pipeline",
      stages: [],
    })
  })

  it("nested stage create payloadda relation-managed workspaceId ni yubormaydi", async () => {
    const { createPipelineWithStages } = await import("@/lib/server/services/pipeline/pipeline.repository")

    await createPipelineWithStages(
      { workspaceId: "ws-1", name: "Main Pipeline" },
      [
        {
          name: "New",
          color: "#3b82f6",
          order: 1,
          stageType: "normal",
          maxInactiveDays: 5,
          creatorId: "user-1",
          creatorName: "Admin",
          workspaceName: "Workspace",
          pipelineName: "Main Pipeline",
        },
      ],
    )

    expect(createMock).toHaveBeenCalledTimes(1)
    const createArgs = createMock.mock.calls[0]?.[0] as {
      data: {
        stages: {
          create: Array<Record<string, unknown>>
        }
      }
    }
    const firstStage = createArgs.data.stages.create[0]

    expect(firstStage).not.toHaveProperty("workspaceId")
    expect(firstStage).toMatchObject({
      name: "New",
      stageType: "normal",
      maxInactiveDays: 5,
      creatorId: "user-1",
      creatorName: "Admin",
      workspaceName: "Workspace",
      pipelineName: "Main Pipeline",
    })
  })

  it("standart voronka avval bo'lganini o'chirilgan qator yoki audit yozuvidan biladi", async () => {
    const { wasDefaultPipelineCreated } = await import("@/lib/server/services/pipeline/pipeline.repository")
    const pipelineFindFirst = vi.fn()
    const auditFindFirst = vi.fn()
    const db = { pipeline: { findFirst: pipelineFindFirst }, auditLog: { findFirst: auditFindFirst } }
    const check = () =>
      wasDefaultPipelineCreated(
        { workspaceId: "ws-1", orgUnitId: "ou-1", departmentId: null, name: "Sotuv voronkasi", entityType: "deals" },
        db as unknown as Parameters<typeof wasDefaultPipelineCreated>[1]
      )

    pipelineFindFirst.mockResolvedValueOnce({ id: "p-1" })
    await expect(check()).resolves.toBe(true)
    // O'chirilganlari ham hisobga olinadi — deletedAt bo'yicha filtr yo'q
    expect(pipelineFindFirst.mock.calls[0][0].where).toEqual({
      workspaceId: "ws-1",
      OR: [
        { orgUnitId: "ou-1" },
        { name: "Sotuv voronkasi", entityType: "deals" },
        // Nomi o'zgartirilib, boshqa bo'limga o'tkazilgan yoki o'chirilgan
        { stages: { some: { pipelineName: "Sotuv voronkasi" } } },
      ],
    })

    // Savatdan butunlay tozalangan: faqat audit yozuvi qolgan
    pipelineFindFirst.mockResolvedValue(null)
    auditFindFirst.mockResolvedValueOnce({ id: "log-1" })
    await expect(check()).resolves.toBe(true)
    expect(auditFindFirst.mock.calls[0][0].where.OR).toEqual([
      { action: "DELETE", payload: { path: ["name"], equals: "Sotuv voronkasi" } },
      { action: "UPDATE", payload: { path: ["old", "name"], equals: "Sotuv voronkasi" } },
    ])

    auditFindFirst.mockResolvedValueOnce(null)
    await expect(check()).resolves.toBe(false)
  })
})
