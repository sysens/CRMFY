import { beforeEach, describe, expect, it, vi } from "vitest"

const { serviceType } = vi.hoisted(() => ({
  serviceType: {
    createMany: vi.fn(),
    findMany: vi.fn().mockResolvedValue([]),
    findFirst: vi.fn().mockResolvedValue(null),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
  },
}))

vi.mock("@/lib/server/db", () => ({ prisma: { serviceType } }))

import { generateCustomFieldKey } from "@/lib/client/custom-fields"
import { createServiceType } from "@/lib/server/service-types"

describe("keys built from names", () => {
  beforeEach(() => {
    serviceType.create.mockClear()
  })

  it("keeps Cyrillic letters in custom field keys and leaves Latin keys as they were", () => {
    expect(generateCustomFieldKey("Паспорт")).toBe("паспорт")
    expect(generateCustomFieldKey("Паспорт 2")).toBe("паспорт_2")
    expect(generateCustomFieldKey("Tug'ilgan sana")).toBe("tugilgan_sana")
    expect(generateCustomFieldKey("Tugʻilgan sana")).toBe("tugilgan_sana")
    expect(generateCustomFieldKey("GPA-score_1")).toBe("gpa_score_1")
    expect(generateCustomFieldKey("!!!")).toBe("")
  })

  it("creates a service type with a Cyrillic name", async () => {
    await createServiceType("ws-1", "Языковые курсы")
    expect(serviceType.create).toHaveBeenCalledWith({
      data: { workspaceId: "ws-1", key: "языковые-курсы", name: "Языковые курсы", isSystem: false },
    })
  })

  it("rejects a service type name without letters or digits", async () => {
    await expect(createServiceType("ws-1", "!!!")).rejects.toThrow("invalid_service_type_name")
  })
})
