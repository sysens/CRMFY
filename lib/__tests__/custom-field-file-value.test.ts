import { NextRequest } from "next/server"
import { expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ upsert: vi.fn(async () => undefined) }))

vi.mock("@/lib/server/auth", () => ({ getAuth: vi.fn(async () => ({ workspace: { id: "ws-1" }, user: { id: "u-1" } })) }))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/custom-fields", () => ({
  CustomFieldValidationError: class extends Error {},
  assertRequiredCustomFields: vi.fn(async () => undefined),
  ensureCustomFieldEntityEditable: vi.fn(async () => ({ ok: true })),
  getCustomFieldValidationMessage: vi.fn(),
  upsertCustomFieldValues: mocks.upsert,
}))

import { POST } from "@/app/api/custom-fields/route"
import { parseCustomFieldFormValues } from "@/lib/client/custom-fields"

const file = { url: "/uploads/pasport.pdf", text: "pasport.pdf" }

it("fayl maydonini o'qiganda havola saqlanadi (faqat nomi emas)", () => {
  const empty = { valueString: null, valueNumber: null, valueBool: null, valueDate: null, valueJson: null }
  expect(
    parseCustomFieldFormValues([
      { ...empty, fieldId: "file", valueString: file.text, valueJson: file },
      { ...empty, fieldId: "tags", valueJson: ["A"] },
      { ...empty, fieldId: "date", valueDate: "2026-05-05T00:00:00.000Z" },
      { ...empty, fieldId: "sum", valueNumber: "12.5" },
    ])
  ).toEqual({ file, tags: ["A"], date: "2026-05-05", sum: 12.5 })
})

it("fayl maydonini saqlaganda valueString havolani bosib ketmaydi", async () => {
  const response = await POST(
    new NextRequest("http://localhost/api/custom-fields", {
      method: "POST",
      body: JSON.stringify({
        fieldId: "cjld2cjxh0000qzrmn831i7rn",
        entityType: "deal",
        entityId: "cjld2cyuq0000t3rmniod1foy",
        serviceTypeKey: "general",
        valueString: file.text,
        valueJson: file,
      }),
    })
  )

  expect(response.status).toBe(200)
  expect(mocks.upsert).toHaveBeenCalledWith(
    expect.objectContaining({ values: [{ fieldId: "cjld2cjxh0000qzrmn831i7rn", value: file }] })
  )
})
