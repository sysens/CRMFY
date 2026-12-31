import { describe, expect, it } from "vitest"

import {
  createEmptyProgramGroup,
  flattenProgramGroupsForCreate,
  parseDurationYears,
  parseTuitionFee,
  programLanguageLabel,
  sanitizeFeeInput,
} from "@/components/universities/program-group-utils"

describe("parseTuitionFee", () => {
  it.each([
    ["5000", 5000],
    ["5000.00", 5000],
    ["5.000", 5000],
    ["5,000", 5000],
    ["1.500.000", 1500000],
  ])("reads %j as %d", (typed, expected) => {
    expect(parseTuitionFee(sanitizeFeeInput(typed, 16))).toBe(expected)
  })

  it.each(["", ",", "5.50.25", "5000.50", "5000,4", "5,000.49", "5.000,50"])("does not guess a whole fee from %j", (value) => {
    expect(parseTuitionFee(value)).toBeNull()
  })
})

describe("programLanguageLabel", () => {
  it.each([
    ["Turkish", "Turkcha"],
    ["English, Kazakh", "Inglizcha, Qozoqcha"],
    ["yaponcha", "Yaponcha"],
  ])("shows %j as %j", (stored, label) => {
    expect(programLanguageLabel(stored)).toBe(label)
  })
})

describe("parseDurationYears", () => {
  it("reads both decimal separators", () => {
    expect(parseDurationYears("4")).toBe(4)
    expect(parseDurationYears(" 1,5 ")).toBe(1.5)
  })

  it.each(["", ",", "0", "0.4", "10.5", "40"])("rejects %j instead of changing it", (value) => {
    expect(parseDurationYears(value)).toBeNull()
  })
})

describe("flattenProgramGroupsForCreate", () => {
  it("keeps the line breaks of the description and requirements", () => {
    const [program] = flattenProgramGroupsForCreate([
      {
        ...createEmptyProgramGroup("Bakalavr"),
        name: " Computer  Engineering ",
        description: "  Birinchi qator\nIkkinchi qator\n",
        requirements: "1. IELTS\n2. Attestat",
      },
    ])

    expect(program).toMatchObject({
      name: "Computer Engineering",
      description: "Birinchi qator\nIkkinchi qator",
      requirements: "1. IELTS\n2. Attestat",
    })
  })
})
