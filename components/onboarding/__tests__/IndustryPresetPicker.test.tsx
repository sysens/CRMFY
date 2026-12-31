import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'

import { IndustryPresetPicker } from '../IndustryPresetPicker'
import { INDUSTRY_PRESETS } from '@/lib/shared/workspace-modules'

afterEach(cleanup)

function Picker() {
  const [value, setValue] = useState<string>(INDUSTRY_PRESETS[0].key)
  return <IndustryPresetPicker value={value} onChange={setValue} />
}

it('strelka tugmasi keyingi sohani tanlaydi', async () => {
  render(<Picker />)
  const [first, second] = screen.getAllByRole('radio')
  expect(first.getAttribute('aria-checked')).toBe('true')

  first.focus()
  fireEvent.keyDown(first, { key: 'ArrowDown' })
  await waitFor(() => expect(second.getAttribute('aria-checked')).toBe('true'))
  expect(document.activeElement).toBe(second)
})
