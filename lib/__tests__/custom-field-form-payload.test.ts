import { expect, it } from "vitest"

import { buildCustomFieldPayload, getMissingRequiredCustomFields } from "@/lib/client/custom-fields"

it("belgilanmagan majburiy katakchani \"Yo'q\" deb hisoblaydi va yuboradi", () => {
  const definitions = [
    { id: "agree", label: "Rozilik", type: "boolean", required: true },
    { id: "vip", label: "VIP", type: "boolean", required: true },
    { id: "news", label: "Yangiliklar", type: "boolean" },
    { id: "city", label: "Shahar", type: "text", required: true },
  ]
  const values = { vip: true, city: "" }

  expect(getMissingRequiredCustomFields(definitions, values)).toEqual(["Shahar"])
  expect(buildCustomFieldPayload(values, definitions)).toEqual([
    { fieldId: "vip", value: true },
    { fieldId: "city", value: "" },
    { fieldId: "agree", value: false },
  ])
})
