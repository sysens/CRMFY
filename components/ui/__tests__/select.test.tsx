import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, expect, it, vi } from 'vitest'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select'

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.hasPointerCapture = vi.fn(() => false)
})

it("tanlov kodda tozalansa ekranda ham bo'shaydi va o'sha variantni qayta tanlash mumkin", async () => {
  const onChange = vi.fn()
  function Form() {
    const [value, setValue] = useState('')
    return (
      <>
        <Select value={value || undefined} onValueChange={(next) => { onChange(next); setValue(next) }}>
          <SelectTrigger><SelectValue placeholder="Dastur" /></SelectTrigger>
          <SelectContent><SelectItem value="p-1">Huquq</SelectItem></SelectContent>
        </Select>
        <button onClick={() => setValue('')}>Tozalash</button>
      </>
    )
  }
  render(<Form />)
  const pick = async () => {
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Huquq' }), { key: 'Enter' })
  }

  await pick()
  expect(screen.getByRole('combobox').textContent).toContain('Huquq')

  fireEvent.click(screen.getByText('Tozalash'))
  expect(screen.getByRole('combobox').textContent).toContain('Dastur')

  await pick()
  expect(screen.getByRole('combobox').textContent).toContain('Huquq')
  expect(onChange).toHaveBeenCalledTimes(2)
})

it("Tab bilan faqat tanlov tugmasiga tushiladi, ichidagi belgi alohida to'xtash joyi emas", () => {
  render(
    <Select>
      <SelectTrigger aria-label="Dastur turi"><SelectValue placeholder="Dastur" /></SelectTrigger>
    </Select>
  )
  const trigger = screen.getByRole('combobox', { name: 'Dastur turi' })
  expect(trigger.querySelector('svg')).not.toBeNull()
  expect(trigger.querySelector('[tabindex]')).toBeNull()
})
