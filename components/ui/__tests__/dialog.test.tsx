import { useState } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'

import { ConfirmProvider, useConfirmDialog } from '../confirm-dialog'
import { Dialog, DialogContent, DialogTitle } from '../dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../dropdown-menu'

type Opened = 'first' | 'second' | null

function Page() {
  const [opened, setOpened] = useState<Opened>(null)
  const [nested, setNested] = useState(false)
  const [hasCard, setHasCard] = useState(true)
  const { confirmAsync } = useConfirmDialog()

  return (
    <>
      {hasCard ? <button onClick={() => setOpened('first')}>karta</button> : null}
      <DropdownMenu>
        <DropdownMenuTrigger>menyu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setOpened('first')}>tahrirlash</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={opened === 'first'} onOpenChange={(open) => setOpened(open ? 'first' : null)}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>birinchi</DialogTitle>
          <input autoFocus aria-label="ism" />
          <button onClick={() => setOpened('second')}>almashtirish</button>
          <button onClick={() => setNested(true)}>ichki</button>
          <button onClick={() => void confirmAsync({ message: "o'chirilsinmi" })}>so'rash</button>
          <button onClick={() => setHasCard(false)}>kartani olib tashlash</button>
        </DialogContent>
      </Dialog>
      <Dialog open={opened === 'second'} onOpenChange={() => setOpened(null)}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>ikkinchi</DialogTitle>
        </DialogContent>
      </Dialog>
      <Dialog open={nested} onOpenChange={setNested}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>ichki oyna</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  )
}

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => userEvent.click(button(name))
const closeTop = () => userEvent.keyboard('{Escape}')
const setup = () =>
  render(
    <ConfirmProvider>
      <Page />
    </ConfirmProvider>
  )

afterEach(cleanup)

it("trigger'siz oyna yopilganda fokus uni ochgan tugmaga qaytadi", async () => {
  setup()
  await click('karta')
  expect(document.activeElement).toBe(screen.getByLabelText('ism'))

  await closeTop()

  await waitFor(() => expect(document.activeElement).toBe(button('karta')))
})

it('menyudan ochilgan oynadan keyin fokus menyu tugmasiga qaytadi', async () => {
  setup()
  await click('menyu')
  await userEvent.click(screen.getByRole('menuitem', { name: 'tahrirlash' }))
  await screen.findByRole('dialog', { name: 'birinchi' })

  await closeTop()

  await waitFor(() => expect(document.activeElement).toBe(button('menyu')))
})

it.each(['ichki', "so'rash"])('"%s" oynasi yopilganda fokus ochiq qolgan oynadagi tugmaga qaytadi', async (name) => {
  setup()
  await click('karta')
  await click(name)
  await waitFor(() => expect(screen.queryByRole('button', { name })).toBeNull())

  await closeTop()
  await waitFor(() => expect(document.activeElement).toBe(button(name)))

  await closeTop()
  await waitFor(() => expect(document.activeElement).toBe(button('karta')))
})

it("oyna o'rniga boshqasi ochilsa ham fokus birinchisini ochgan kartaga qaytadi", async () => {
  setup()
  await click('karta')
  await click('almashtirish')
  const second = await screen.findByRole('dialog', { name: 'ikkinchi' })
  await waitFor(() => expect(second.contains(document.activeElement)).toBe(true))

  await closeTop()

  await waitFor(() => expect(document.activeElement).toBe(button('karta')))
})

it("ochgan element sahifada qolmagan bo'lsa ham oyna xatosiz yopiladi", async () => {
  setup()
  await click('karta')
  await click('kartani olib tashlash')

  await closeTop()

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(document.body)
})
