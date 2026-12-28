import { describe, expect, it } from "vitest"

import {
  INDUSTRY_PRESETS,
  getDisabledPermissionResources,
  getIndustryPreset,
  isIndustryKey,
  isModuleEnabled,
  isSupportedCurrency,
  isValidTimeZone,
  normalizeEnabledModules,
} from "@/lib/shared/workspace-modules"

describe("workspace modules", () => {
  it("normalizes enabled modules: drops unknown values and duplicates", () => {
    expect(normalizeEnabledModules(["education", "education", "unknown", 42])).toEqual(["education"])
    expect(normalizeEnabledModules(null)).toEqual([])
    expect(normalizeEnabledModules("education")).toEqual([])
  })

  it("checks module enablement safely", () => {
    expect(isModuleEnabled(["education"], "education")).toBe(true)
    expect(isModuleEnabled([], "education")).toBe(false)
    expect(isModuleEnabled(undefined, "education")).toBe(false)
  })

  it("hides education permission resources when module is disabled", () => {
    const hidden = getDisabledPermissionResources([])
    expect(hidden.has("applications")).toBe(true)
    expect(hidden.has("universities")).toBe(true)
    expect(hidden.has("deals")).toBe(false)

    expect(getDisabledPermissionResources(["education"]).size).toBe(0)
  })

  it("falls back to the general industry preset", () => {
    expect(getIndustryPreset("does-not-exist").key).toBe("general")
    expect(getIndustryPreset("education_consulting").modules).toContain("education")
    expect(isIndustryKey("real_estate")).toBe(true)
    expect(isIndustryKey("nope")).toBe(false)
  })

  it("every industry preset has exactly one won and one lost stage", () => {
    for (const preset of INDUSTRY_PRESETS) {
      const stages = preset.stages as ReadonlyArray<{ stageType?: string }>
      expect(stages.filter((stage) => stage.stageType === "won")).toHaveLength(1)
      expect(stages.filter((stage) => stage.stageType === "lost")).toHaveLength(1)
    }
  })

  it("validates localization values", () => {
    expect(isValidTimeZone("Asia/Tashkent")).toBe(true)
    expect(isValidTimeZone("Europe/Istanbul")).toBe(true)
    expect(isValidTimeZone("Mars/Olympus")).toBe(false)
    expect(isValidTimeZone("")).toBe(false)
    expect(isSupportedCurrency("UZS")).toBe(true)
    expect(isSupportedCurrency("XYZ")).toBe(false)
  })
})
