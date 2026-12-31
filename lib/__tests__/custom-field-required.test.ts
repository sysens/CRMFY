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

import {
  assertRequiredCustomFields,
  CustomFieldValidationError,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"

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

describe("email va telefon maydonlari", () => {
  const contactFields = [
    { id: "f-email", label: "Ish pochtasi", type: "email", optionsJson: null, required: false, serviceType: null },
    { id: "f-phone", label: "Uy telefoni", type: "phone", optionsJson: null, required: false, serviceType: null },
  ]
  const check = (fieldId: string, value: unknown, entityId?: string) =>
    assertRequiredCustomFields({
      workspaceId: "ws-1",
      entityType: "lead" as never,
      entityId,
      values: [{ fieldId, value }],
    })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.definitionFindMany.mockResolvedValue(contactFields)
    mocks.valueFindMany.mockResolvedValue([])
  })

  it("ochiq-oydin xato qiymatni o'zbekcha xabar bilan rad etadi", async () => {
    for (const value of ["olim", "olim@mail", "olim @mail.uz", "a@b@c.uz"]) {
      await expect(check("f-email", value)).rejects.toMatchObject({ code: "invalid_email" })
    }
    for (const value of ["12345", "bilmayman", "90 123 45 67 uy"]) {
      await expect(check("f-phone", value)).rejects.toMatchObject({ code: "invalid_phone" })
    }
    const error = await check("f-phone", "12").catch((reason: unknown) => reason)
    expect(getCustomFieldValidationMessage(error)).toContain('"Uy telefoni" uchun telefon raqami noto\'g\'ri')
  })

  it("to'g'ri va bo'sh qiymatni o'tkazadi", async () => {
    for (const value of ["olim@mail.uz", " Olim.K+crm@sub.mail.co.uk ", "", null]) {
      await expect(check("f-email", value)).resolves.toBeUndefined()
    }
    for (const value of ["+998 (90) 123-45-67", "2345678", "", null]) {
      await expect(check("f-phone", value)).resolves.toBeUndefined()
    }
  })

  it("o'zgarmagan eski xato qiymat saqlashni to'xtatmaydi, yangisi esa to'xtatadi", async () => {
    mocks.valueFindMany.mockResolvedValue([{ fieldId: "f-email", valueString: "olim@mail" }])
    await expect(check("f-email", "olim@mail", "lead-1")).resolves.toBeUndefined()
    expect(mocks.valueFindMany.mock.calls[0][0].where).toMatchObject({ workspaceId: "ws-1", entityId: "lead-1" })
    await expect(check("f-email", "karim@mail", "lead-1")).rejects.toMatchObject({ code: "invalid_email" })
  })

  it("veb-forma javobi noto'g'ri telefon bilan ham saqlanadi", async () => {
    const upsert = vi.fn(async () => undefined)
    await upsertCustomFieldValues({
      workspaceId: "ws-1",
      entityType: "lead" as never,
      entityId: "lead-1",
      values: [{ fieldId: "f-phone", value: "ertaga aytaman" }],
      db: { customFieldDefinition: { findMany: async () => contactFields }, customFieldValue: { upsert } } as never,
    })
    expect(upsert).toHaveBeenCalledOnce()
  })
})

describe("upsertCustomFieldValues", () => {
  it("bazaga sig'maydigan uzun raqamni tushunarli xato bilan rad etadi", async () => {
    const upsert = vi.fn(async (_args: { create: { valueNumber: unknown } }) => undefined)
    const db = {
      customFieldDefinition: {
        findMany: async () => [{ id: "f-num", label: "Karta", type: "number", optionsJson: null, required: false }],
      },
      customFieldValue: { upsert },
    }
    const save = (value: string) =>
      upsertCustomFieldValues({
        workspaceId: "ws-1",
        entityType: "deal" as never,
        entityId: "deal-1",
        values: [{ fieldId: "f-num", value }],
        db: db as never,
      })

    const error = await save("8600123412341234").catch((reason: unknown) => reason)
    expect(error).toMatchObject({ code: "number_too_large", fieldId: "f-num" })
    expect(getCustomFieldValidationMessage(error)).toContain('"Karta" uchun raqam juda uzun')
    expect(upsert).not.toHaveBeenCalled()

    await save("99999999999999")
    expect(String(upsert.mock.calls[0][0].create.valueNumber)).toBe("99999999999999")

    // Vergul bilan yozilgan kasr va minglik ajratgichlar; raqam bo'lmagan matn esa saqlanmaydi
    for (const [text, number] of [["12,5", "12.5"], ["-0,75", "-0.75"], ["1 500 000", "1500000"], ["-1,500", "-1500"]]) {
      await save(text)
      expect(String(upsert.mock.lastCall?.[0].create.valueNumber)).toBe(number)
    }
    await expect(save("5000-6000")).rejects.toMatchObject({ code: "invalid_number" })
  })
})
