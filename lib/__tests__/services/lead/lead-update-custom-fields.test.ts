import { expect, it, vi } from "vitest"

import type { AuthenticatedContext } from "@/lib/server/api-handler"

const mocks = vi.hoisted(() => ({ update: vi.fn(), upsertCustomFieldValues: vi.fn() }))

vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/queue", () => ({ createQueue: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/services/lead.service", () => ({
  leadService: {
    findById: vi.fn(async () => ({ id: "lead-1", status: "stage_new", ownerId: "user-1" })),
    update: mocks.update,
  },
}))
vi.mock("@/lib/server/entity-preferences", () => ({
  resolveEducationPreference: vi.fn(),
  resolveServiceTypeContext: vi.fn(async () => ({ id: "st-1", key: "general" })),
}))
vi.mock("@/lib/server/custom-fields", () => ({
  assertRequiredCustomFields: vi.fn(),
  upsertCustomFieldValues: mocks.upsertCustomFieldValues,
}))

import { leadManagementService } from "@/lib/server/services/lead-management.service"

it("maydon qiymati rad etilsa lidning boshqa o'zgarishlari ham saqlanmaydi", async () => {
  const auth = { user: { id: "user-1" }, workspace: { id: "ws-1" } } as unknown as AuthenticatedContext
  mocks.upsertCustomFieldValues.mockRejectedValue(new Error("invalid_option"))

  await expect(
    leadManagementService.updateLead(auth, "lead-1", { title: "Yangi nom", customFields: [{ fieldId: "f-1", value: "x" }] })
  ).rejects.toThrow("invalid_option")
  expect(mocks.update).not.toHaveBeenCalled()
})
