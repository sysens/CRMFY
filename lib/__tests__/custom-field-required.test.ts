import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  definitionFindMany: vi.fn(),
  valueFindMany: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    customFieldDefinition: { findMany: mocks.definitionFindMany },
    customFieldValue: { findMany: mocks.valueFindMany },
  },
}))

vi.mock("@/lib/server/service-types", () => ({
  ensureDefaultServiceTypes: vi.fn(async () => undefined),
  getServiceTypeByKey: vi.fn(async () => ({ id: "st-1", key: "general" })),
}))

vi.mock("@/lib/server/permissions", () => ({
  canAccessEntity: vi.fn(),
  hasResourceActionForAuth: vi.fn(),
}))

import { assertRequiredCustomFields, CustomFieldValidationError } from "@/lib/server/custom-fields"

const definitions = [
  { id: "f-required", label: "Pasport", type: "text", optionsJson: null, required: true, serviceType: null },
  { id: "f-optional", label: "Izoh", type: "text", optionsJson: null, required: false, serviceType: null },
]

describe("assertRequiredCustomFields", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.definitionFindMany.mockResolvedValue(definitions)
  })

  it("enforces all required fields on create", async () => {
    await expect(
      assertRequiredCustomFields({
        workspaceId: "ws-1",
        entityType: "contact" as never,
        values: [{ fieldId: "f-optional", value: "x" }],
      })
    ).rejects.toBeInstanceOf(CustomFieldValidationError)
  })

  it("does not block saving other fields on existing records missing a required value", async () => {
    await expect(
      assertRequiredCustomFields({
        workspaceId: "ws-1",
        entityType: "contact" as never,
        entityId: "contact-1",
        values: [{ fieldId: "f-optional", value: "x" }],
      })
    ).resolves.toBeUndefined()
  })

  it("still prevents clearing a required field on update", async () => {
    await expect(
      assertRequiredCustomFields({
        workspaceId: "ws-1",
        entityType: "contact" as never,
        entityId: "contact-1",
        values: [{ fieldId: "f-required", value: "" }],
      })
    ).rejects.toMatchObject({ code: "required_field_missing", fieldId: "f-required" })
  })
})
