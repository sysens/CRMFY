import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { SalesScriptNodeEditor } from '../sales-scripts/SalesScriptNodeEditor'
import { createEmptyScriptNode, removeScriptNode, type ScriptNodeDraft } from '../sales-scripts/types'

afterEach(cleanup)

it('edits and removes one option of a saved script whose options have no ids', () => {
  let current: ScriptNodeDraft = {
    ...createEmptyScriptNode(0),
    options: [{ label: 'Birinchi' }, { label: 'Ikkinchi' }, { label: 'Uchinchi' }],
  }
  function Editor() {
    const [node, setNode] = useState(current)
    current = node
    return <SalesScriptNodeEditor node={node} nodes={[node]} onChange={setNode} onRemove={() => undefined} />
  }
  render(<Editor />)

  fireEvent.change(screen.getByDisplayValue('Ikkinchi'), { target: { value: 'Narx qimmat' } })
  expect(current.options.map((option) => option.label)).toEqual(['Birinchi', 'Narx qimmat', 'Uchinchi'])

  const removeButtons = screen.getAllByRole('button').slice(-3)
  fireEvent.click(removeButtons[0])
  expect(current.options.map((option) => option.label)).toEqual(['Narx qimmat', 'Uchinchi'])
})

it('sarlavhasi hali yozilmagan oldingi qadam ichki id bilan emas, tartib raqami bilan ko\'rinadi', () => {
  const first = createEmptyScriptNode(0)
  const second = createEmptyScriptNode(1, first.id)
  render(<SalesScriptNodeEditor node={second} nodes={[first, second]} onChange={() => undefined} onRemove={() => undefined} />)

  expect(screen.getAllByRole('combobox').map((trigger) => trigger.textContent)).toContain('1-qadam')
})

it('teglarni vergul bilan yozib bo\'ladi: ular maydondan chiqilganda ajratiladi', () => {
  let current: ScriptNodeDraft = { ...createEmptyScriptNode(0), tags: ['cold'] }
  function Editor() {
    const [node, setNode] = useState(current)
    current = node
    return <SalesScriptNodeEditor node={node} nodes={[node]} onChange={setNode} onRemove={() => undefined} />
  }
  render(<Editor />)

  const input = screen.getByDisplayValue('cold') as HTMLInputElement
  fireEvent.change(input, { target: { value: 'cold,' } })
  expect(input.value).toBe('cold,')

  fireEvent.change(input, { target: { value: 'cold, qualified, ' } })
  fireEvent.blur(input)
  expect(current.tags).toEqual(['cold', 'qualified'])
})

it('o\'chirilgan qadamga havola qoldirmaydi', () => {
  const node = (id: string, parentId: string | null, order: number, nextNodeId?: string): ScriptNodeDraft => ({
    ...createEmptyScriptNode(order),
    id,
    parentId,
    options: nextNodeId ? [{ label: 'Ha', nextNodeId }] : [],
  })
  const nodes = [node('a', null, 0, 'b'), node('b', 'a', 1), node('c', 'b', 2, 'a')]

  expect(removeScriptNode(nodes, 'b').map(({ id, parentId, order, options }) => ({ id, parentId, order, options }))).toEqual([
    { id: 'a', parentId: null, order: 0, options: [{ label: 'Ha' }] },
    { id: 'c', parentId: 'a', order: 1, options: [{ label: 'Ha', nextNodeId: 'a' }] },
  ])
  // Boshlang'ich qadam o'chsa, keyingisi boshlanish bo'ladi
  expect(removeScriptNode(nodes, 'a').find(({ id }) => id === 'b')?.parentId).toBeNull()
})

it('tarmoqlangan boshlang\'ich qadam o\'chsa ham bitta boshlanish qoladi', () => {
  const node = (id: string, parentId: string | null, order: number): ScriptNodeDraft => ({
    ...createEmptyScriptNode(order, parentId),
    id,
  })
  const nodes = [node('a', null, 0), node('b', 'a', 1), node('c', 'a', 2), node('d', 'c', 3)]

  expect(removeScriptNode(nodes, 'a').map(({ id, parentId }) => [id, parentId])).toEqual([
    ['b', null],
    ['c', 'b'],
    ['d', 'c'],
  ])
})
