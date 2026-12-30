import { beforeEach, describe, expect, it, vi } from "vitest"

const { db } = vi.hoisted(() => ({
  db: {
    university: { findFirst: vi.fn() },
    faculty: { findFirst: vi.fn() },
    program: { findFirst: vi.fn() },
  },
}))

vi.mock("@/lib/server/db", () => ({ prisma: db }))
vi.mock("@/lib/server/workspace-settings", () => ({ isWorkspaceModuleEnabled: vi.fn(async () => true) }))

import { resolveEducationPreference } from "@/lib/server/entity-preferences"

const input = { workspaceId: "ws-1", universityId: "u-1", programId: "p-1" }

describe("resolveEducationPreference", () => {
  beforeEach(() => {
    db.university.findFirst.mockResolvedValue({ id: "u-1", isActive: false })
    db.program.findFirst.mockResolvedValue({ id: "p-1", universityId: "u-1", facultyId: null, isActive: false })
  })

  it("refuses an inactive university or program as a new choice", async () => {
    await expect(resolveEducationPreference(input)).rejects.toThrow("university_inactive")
    await expect(
      resolveEducationPreference({ ...input, current: { universityId: "u-1", programId: "p-2" } })
    ).rejects.toThrow("program_inactive")
  })

  it("lets a record keep the choice that was made inactive later", async () => {
    await expect(
      resolveEducationPreference({ ...input, current: { universityId: "u-1", programId: "p-1" } })
    ).resolves.toEqual({ universityId: "u-1", facultyId: null, programId: "p-1" })
  })
})
