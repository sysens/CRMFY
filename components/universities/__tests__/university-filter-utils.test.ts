import { describe, expect, it } from "vitest"

import type { Program, University } from "@/components/universities/types"
import { buildUniversityDirectoryRows } from "@/components/universities/university-directory-utils"
import {
  buildFeeBounds,
  buildInitialUniversityFilters,
  buildUniversityFilterOptions,
  filterUniversities,
  resolveFeeCurrency,
  resolveUniversityFilters,
  syncTuitionRange,
  type UniversityFilters,
} from "@/components/universities/university-filter-utils"

function program(id: string, overrides: Partial<Program> = {}): Program {
  return {
    id,
    facultyId: null,
    name: id,
    degree: "Bakalavr",
    language: "Turkish",
    hasDiplomaThesis: false,
    durationYears: 4,
    tuitionFee: null,
    currency: "USD",
    description: null,
    requirements: null,
    isActive: true,
    ...overrides,
  }
}

function university(id: string, faculties: string[], programs: Program[]): University {
  return {
    id,
    name: id,
    country: "Turkey",
    city: "Istanbul",
    website: null,
    logoUrl: null,
    brochurePdfUrl: null,
    brochurePdfFileName: null,
    brochurePdfSizeBytes: null,
    description: null,
    isActive: true,
    faculties: faculties.map((name) => ({ id: `${id}-${name}`, name })),
    programs,
    customFields: [],
  }
}

const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id)

describe("university filters", () => {
  const cheap = program("cheap", { tuitionFee: 5_000_000, currency: "UZS", language: "English, Turkish" })
  const usd = program("usd", { tuitionFee: 8_000, durationYears: 10 })
  const costly = program("costly", { tuitionFee: 50_000, durationYears: 2 })
  const universities = [
    university("empty", ["Huquq"], []),
    university("uzs", [], [cheap]),
    university("dollar", ["Tibbiyot"], [usd, costly]),
  ]
  const bounds = buildFeeBounds(universities, "USD")
  const filters = (patch: Partial<UniversityFilters>): UniversityFilters => ({
    ...buildInitialUniversityFilters(bounds),
    currency: "USD",
    ...patch,
  })

  it("finds a university or faculty that has no programs yet", () => {
    const byUniversity = filters({ universityId: "empty" })
    const byFaculty = filters({ faculty: "Huquq" })

    expect(ids(filterUniversities(universities, byUniversity, bounds))).toEqual(["empty"])
    expect(ids(filterUniversities(universities, byFaculty, bounds))).toEqual(["empty"])
    expect(ids(buildUniversityDirectoryRows(universities, byFaculty, bounds, "faculties"))).toEqual(["empty:empty-Huquq"])
    // Dastur filtri qo'shilsa dasturi yo'q universitet chiqmaydi
    expect(filterUniversities(universities, filters({ universityId: "empty", degree: "Bakalavr" }), bounds)).toEqual([])
  })

  it("offers each language of a multi-language program once and matches it", () => {
    const options = buildUniversityFilterOptions(universities, filters({}), bounds)

    expect(options.languages).toEqual([
      { value: "English", label: "Inglizcha" },
      { value: "Turkish", label: "Turkcha" },
    ])
    expect(ids(filterUniversities(universities, filters({ language: "English" }), bounds))).toEqual(["uzs"])
    expect(
      ids(buildUniversityDirectoryRows(universities, filters({ language: "Turkish" }), bounds, "programs"))
    ).toEqual(["cheap", "usd", "costly"])
  })

  it("lists durations in number order", () => {
    const options = buildUniversityFilterOptions(universities, filters({}), bounds)

    expect(options.durations.map((option) => option.value)).toEqual(["2", "4", "10"])
  })

  it("compares fees only inside the selected currency", () => {
    expect(buildFeeBounds(universities, "USD")).toEqual([0, 100_000])
    expect(buildFeeBounds(universities, "UZS")).toEqual([0, 5_000_000])
    expect(
      ids(buildUniversityDirectoryRows(universities, filters({ tuitionRange: [0, 10_000] }), bounds, "programs"))
    ).toEqual(["usd"])
    expect(
      ids(
        buildUniversityDirectoryRows(
          universities,
          filters({ currency: "UZS", tuitionRange: [1_000_000, 5_000_000] }),
          buildFeeBounds(universities, "UZS"),
          "programs"
        )
      )
    ).toEqual(["cheap"])
  })

  it("starts with the most used currency and drops one that is no longer used", () => {
    expect(resolveFeeCurrency(universities, "")).toBe("USD")
    expect(resolveFeeCurrency(universities, "UZS")).toBe("UZS")
    expect(resolveFeeCurrency([universities[1]], "USD")).toBe("UZS")
    expect(resolveFeeCurrency([], "")).toBe("USD")
  })

  it("returns a filter to all when its value was renamed or deleted, and keeps the others", () => {
    const selected = filters({ universityId: "gone", faculty: "Eski nom", degree: "Bakalavr", language: "English" })

    expect(resolveUniversityFilters(universities, selected)).toMatchObject({
      universityId: "all",
      faculty: "all",
      degree: "Bakalavr",
      language: "English",
      durationYears: "all",
    })
  })
})

describe("syncTuitionRange", () => {
  it("follows the new bounds while the user has not touched the slider", () => {
    expect(syncTuitionRange([0, 100_000], [0, 100_000], [0, 250_000])).toEqual([0, 250_000])
  })

  it("keeps the chosen ends and clamps them to the new bounds", () => {
    expect(syncTuitionRange([5_000, 20_000], [0, 100_000], [0, 250_000])).toEqual([5_000, 20_000])
    expect(syncTuitionRange([5_000, 200_000], [0, 250_000], [0, 100_000])).toEqual([5_000, 100_000])
    expect(syncTuitionRange([5_000, 100_000], [0, 100_000], [0, 250_000])).toEqual([5_000, 250_000])
  })
})
