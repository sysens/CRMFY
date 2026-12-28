import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  settingsFindUnique: vi.fn(),
  settingsFindMany: vi.fn(),
  settingsUpsert: vi.fn(),
  workspaceFindMany: vi.fn(),
  getWorkspaceSettings: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspaceAutomationSettings: {
      findUnique: mocks.settingsFindUnique,
      findMany: mocks.settingsFindMany,
      upsert: mocks.settingsUpsert,
    },
    workspace: { findMany: mocks.workspaceFindMany },
  },
}))

vi.mock("@/lib/server/workspace-settings", () => ({
  getWorkspaceSettings: mocks.getWorkspaceSettings,
}))

import {
  getWorkspaceAutomationSettings,
  listLeadSlaEnabledWorkspaceIds,
  resolveLeadSlaEffective,
  updateWorkspaceAutomationSettings,
} from "@/lib/server/workspace-automation-settings"

describe("workspace automation settings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("defaults lead SLA to ON only for education_consulting", () => {
    expect(resolveLeadSlaEffective(null, "education_consulting")).toBe(true)
    expect(resolveLeadSlaEffective(null, "general")).toBe(false)
    expect(resolveLeadSlaEffective(undefined, "clinic")).toBe(false)
    expect(resolveLeadSlaEffective(false, "education_consulting")).toBe(false)
    expect(resolveLeadSlaEffective(true, "general")).toBe(true)
  })

  it("returns explicit value and effective flag", async () => {
    mocks.settingsFindUnique.mockResolvedValueOnce(null)
    mocks.getWorkspaceSettings.mockResolvedValueOnce({ industry: "general" })
    await expect(getWorkspaceAutomationSettings("ws-1")).resolves.toEqual({
      leadSlaEnabled: null,
      leadSlaEffective: false,
    })
  })

  it("upserts the explicit value", async () => {
    mocks.settingsUpsert.mockResolvedValueOnce({})
    mocks.settingsFindUnique.mockResolvedValueOnce({ leadSlaEnabled: true })
    mocks.getWorkspaceSettings.mockResolvedValueOnce({ industry: "general" })

    const result = await updateWorkspaceAutomationSettings("ws-1", { leadSlaEnabled: true })
    expect(mocks.settingsUpsert).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1" },
      create: { workspaceId: "ws-1", leadSlaEnabled: true },
      update: { leadSlaEnabled: true },
    })
    expect(result).toEqual({ leadSlaEnabled: true, leadSlaEffective: true })
  })

  it("resolves enabled workspaces in two queries (explicit rows + default industry)", async () => {
    mocks.settingsFindMany.mockResolvedValueOnce([
      { workspaceId: "ws-edu-off", leadSlaEnabled: false },
      { workspaceId: "ws-general-on", leadSlaEnabled: true },
    ])
    mocks.workspaceFindMany.mockResolvedValueOnce([{ id: "ws-edu" }, { id: "ws-edu-off" }])

    const ids = await listLeadSlaEnabledWorkspaceIds()

    expect(ids.sort()).toEqual(["ws-edu", "ws-general-on"])
    expect(mocks.settingsFindMany).toHaveBeenCalledTimes(1)
    expect(mocks.workspaceFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { industry: "education_consulting" } })
    )
  })

  it("scopes the batch lookup to the given workspace ids", async () => {
    mocks.settingsFindMany.mockResolvedValueOnce([])
    mocks.workspaceFindMany.mockResolvedValueOnce([])

    await listLeadSlaEnabledWorkspaceIds(["ws-1", "ws-2", "ws-1"])

    expect(mocks.settingsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { leadSlaEnabled: { not: null }, workspaceId: { in: ["ws-1", "ws-2"] } },
      })
    )
    expect(mocks.workspaceFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { industry: "education_consulting", id: { in: ["ws-1", "ws-2"] } },
      })
    )
    await expect(listLeadSlaEnabledWorkspaceIds([])).resolves.toEqual([])
  })
})
