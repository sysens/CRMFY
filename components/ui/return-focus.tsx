"use client"

import * as React from "react"

/** Oyna (content) → uni ochgan elementlar: yopilganda sahifada qolgan birinchisi fokusni qaytarib oladi */
const openersByWindow = new WeakMap<Element, HTMLElement[]>()
const OpenersContext = React.createContext<HTMLElement[]>([])

function findOpeners(element: Element | null): HTMLElement[] {
  if (!(element instanceof HTMLElement) || element === document.body) return []

  // Menyu va popover oyna ochilishi bilan yopiladi: ulardan keyin ularni ochgan tugma turadi
  const popper = element.closest("[data-radix-popper-content-wrapper] > *")
  if (popper) {
    return [element, ...findOpeners(document.querySelector(`[aria-controls="${popper.id}"]`))]
  }

  // Ochgan tugma yo'qolsa fokus hali ochiq oynada qoladi, u ham yopilgan bo'lsa — uni ochgan elementga o'tadi
  const parent = element.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]')
  return parent ? [element, parent, ...(openersByWindow.get(parent) ?? [])] : [element]
}

/**
 * Trigger'siz (faqat `open` bilan boshqariladigan) oynani nima ochganini eslab qoladi: Radix fokusni
 * faqat o'z Trigger'iga qaytaradi. Render paytida o'qiladi — keyin autoFocus fokusni oynaga olib o'tadi.
 */
export function OpenersProvider({ open = false, children }: { open?: boolean; children: React.ReactNode }) {
  const [state, setState] = React.useState({ open: false, openers: [] as HTMLElement[] })
  if (open !== state.open) {
    setState({
      open,
      openers: open && typeof document !== "undefined" ? findOpeners(document.activeElement) : state.openers,
    })
  }

  return <OpenersContext.Provider value={state.openers}>{children}</OpenersContext.Provider>
}

export function useReturnFocus(onCloseAutoFocus?: (event: Event) => void) {
  const openers = React.useContext(OpenersContext)

  return {
    ref: React.useCallback(
      (node: HTMLElement | null) => {
        if (node) openersByWindow.set(node, openers)
      },
      [openers]
    ),
    onCloseAutoFocus: (event: Event) => {
      onCloseAutoFocus?.(event)
      // Fokus boshqa joyda bo'lsa (keyingi oyna ochilgan yoki foydalanuvchi boshqa maydonni bosgan) tortib olinmaydi
      if (event.defaultPrevented || document.activeElement !== document.body) return

      for (const opener of openers) {
        opener.focus({ preventScroll: true })
        if (document.activeElement === opener) {
          event.preventDefault()
          return
        }
      }
    },
  }
}
