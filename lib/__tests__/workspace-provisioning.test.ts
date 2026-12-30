import { expect, it } from "vitest"

import { buildWorkspaceSettingsData } from "@/lib/server/workspace-provisioning"
import { normalizePhoneNumber } from "@/lib/shared/phone"

it("mamlakat kiritilmasa uni vaqt mintaqasidan oladi, mahalliy raqam to'g'ri kod bilan saqlanadi", () => {
  const { country } = buildWorkspaceSettingsData({ timezone: "Asia/Tashkent" })
  expect(country).toBe("UZ")
  expect(normalizePhoneNumber("90 777 11 22", { defaultCountry: country })).toBe("+998907771122")

  expect(buildWorkspaceSettingsData({ timezone: "Asia/Tashkent", country: "kz" }).country).toBe("KZ")
  expect(buildWorkspaceSettingsData({ timezone: "Europe/Paris" }).country).toBeNull()
  expect(buildWorkspaceSettingsData().country).toBeNull()
})
