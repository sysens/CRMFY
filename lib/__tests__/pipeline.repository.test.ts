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
})
