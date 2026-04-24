import { beforeEach, describe, expect, it, vi } from "vitest"

const findSalesScripts = vi.fn()
const findSalesScriptById = vi.fn()
const createSalesScript = vi.fn()
const updateSalesScript = vi.fn()
const deleteSalesScript = vi.fn()

vi.mock("@/lib/server/services/sales-script/sales-script.repository", () => ({
  findSalesScripts,
  findSalesScriptById,
  createSalesScript,
  updateSalesScript,
  deleteSalesScript,
}))

describe("sales script service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("passes activeOnly filter for published-only visibility", async () => {
    findSalesScripts.mockResolvedValue([
      { id: "script-1", name: "Intro", isActive: true, nodes: [] },
    ])

    const { salesScriptService } = await import("@/lib/server/services/sales-script/sales-script.service")
    const result = await salesScriptService.list({
      workspaceId: "ws-1",
      activeOnly: true,
    })

    expect(findSalesScripts).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      activeOnly: true,
    })
    expect(result).toHaveLength(1)
  })

  it("throws when updating a non-existing script tree", async () => {
    updateSalesScript.mockResolvedValue(null)

    const { salesScriptService } = await import("@/lib/server/services/sales-script/sales-script.service")

    await expect(
      salesScriptService.update("ws-1", "missing-script", {
        isActive: false,
        nodes: [
          {
            id: "node-1",
            type: "question",
            title: "Savol",
            content: "Matn",
            order: 0,
          },
        ],
      })
    ).rejects.toThrow("Sales script not found")
  })

  it("returns the updated node tree for publish/unpublish changes", async () => {
    updateSalesScript.mockResolvedValue({
      id: "script-1",
      name: "Sales script",
      isActive: false,
      nodes: [
        {
          id: "node-1",
          type: "question",
          title: "Savol",
          content: "Matn",
          order: 0,
        },
      ],
    })

    const { salesScriptService } = await import("@/lib/server/services/sales-script/sales-script.service")
    const result = await salesScriptService.update("ws-1", "script-1", {
      isActive: false,
      nodes: [
        {
          id: "node-1",
          type: "question",
          title: "Savol",
          content: "Matn",
          order: 0,
        },
      ],
    })

    expect(result.isActive).toBe(false)
    expect(result.nodes).toHaveLength(1)
  })
})
