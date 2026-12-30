import { act, cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { Program, University, UniversityFilters } from "@/components/universities"

const mocks = vi.hoisted(() => ({
  universities: [] as unknown[],
  panel: { current: null as unknown },
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/components/universities", () => ({
  CreateUniversityDialog: () => null,
  EditUniversityDialog: () => null,
  UniversityPdfPreviewDialog: () => null,
  UniversitiesTable: () => null,
  UniversitiesFilterPanel: (props: unknown) => {
    mocks.panel.current = props
    return null
  },
  useUniversities: () => ({
    universities: mocks.universities,
    permissions: { canView: true, canViewApplications: true },
    loading: false,
    refreshing: false,
    error: null,
  }),
}))

import UniversitiesPage from "../page"

const panel = () =>
  mocks.panel.current as { filters: UniversityFilters; onChange: (filters: UniversityFilters) => void }

function university(id: string, currency: string, tuitionFee: number): University {
  const program = { id: `${id}-p`, name: id, degree: "Bakalavr", language: "Turkish", currency, tuitionFee }
  return { id, name: id, country: "Turkey", faculties: [], programs: [program as Program] } as unknown as University
}

describe("UniversitiesPage fee filter", () => {
  afterEach(cleanup)

  it("drops a range chosen in a currency that no program uses any more", () => {
    const dollar = university("dollar", "USD", 5_000)
    mocks.universities = [dollar, university("sum", "UZS", 5_000_000)]
    const { rerender } = render(<UniversitiesPage />)

    act(() => panel().onChange({ ...panel().filters, currency: "UZS" }))
    act(() => panel().onChange({ ...panel().filters, tuitionRange: [1_000_000, 3_000_000] }))
    expect(panel().filters).toMatchObject({ currency: "UZS", tuitionRange: [1_000_000, 3_000_000] })

    mocks.universities = [dollar]
    rerender(<UniversitiesPage />)

    expect(panel().filters).toMatchObject({ currency: "USD", tuitionRange: [0, 100_000] })
  })
})
