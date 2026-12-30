import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DashboardFilters } from '../DashboardFilters'

afterEach(cleanup)

describe('DashboardFilters', () => {
  it("klaviaturada yozilayotgan sanani o'chirmaydi va faqat to'liq yilni filtrga beradi", () => {
    const setStartDate = vi.fn()
    render(
      <DashboardFilters
        period="custom"
        setPeriod={vi.fn()}
        pipelineId="all"
        setPipelineId={vi.fn()}
        branchId="all"
        setBranchId={vi.fn()}
        startDate=""
        setStartDate={setStartDate}
        endDate=""
        setEndDate={vi.fn()}
        allPipelines={[]}
        allBranches={[]}
      />
    )
    const input = screen.getByLabelText<HTMLInputElement>('Boshlanish sanasi')

    // Yilning birinchi raqami: URL hali yangilanmagan (startDate="" qoladi)
    fireEvent.change(input, { target: { value: '0002-12-29' } })
    expect(input.value).toBe('0002-12-29')
    expect(setStartDate).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '2026-12-29' } })
    expect(input.value).toBe('2026-12-29')
    expect(setStartDate.mock.calls).toEqual([['2026-12-29']])
  })
})
