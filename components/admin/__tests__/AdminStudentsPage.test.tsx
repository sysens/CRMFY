import React from 'react'
import { render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@/components/dashboard/widgets/PipelineDistributionWidget', () => ({
  PipelineDistributionWidget: () => <div>Arizalar taqsimoti</div>,
}))

import { AdminStudentsPage } from '../AdminStudentsPage'

afterEach(() => vi.unstubAllGlobals())

it('does not say there is no data when the students failed to load', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: "Yuklab bo'lmadi" }, { status: 500 })))
  render(<AdminStudentsPage />)

  expect(await screen.findByText("Yuklab bo'lmadi")).toBeTruthy()
  expect(screen.queryByText("Ma'lumot yo'q")).toBeNull()
  expect(screen.queryByText('Arizalar taqsimoti')).toBeNull()
})
