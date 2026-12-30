import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react"

import { Input } from "@/components/ui/input"

// Brauzerlarda TextEvent bor, jsdom'da yo'q: React onBeforeInput'ni shunga qarab textInput'ga ulaydi
vi.hoisted(() => Object.assign(window, { TextEvent: UIEvent }))

const insertText = vi.fn()

function type(data: string) {
  const input = screen.getByLabelText("Summa")
  const event = createEvent("textInput", input, { bubbles: true, cancelable: true })
  Object.defineProperty(event, "data", { value: data })
  fireEvent(input, event)
  return event.defaultPrevented
}

function SavedNumber({ inForm = false }) {
  const [value, setValue] = useState("5000")
  const input = <Input type="number" aria-label="Summa" value={value} onChange={(event) => setValue(event.target.value)} />
  return (
    <>
      {inForm ? <form>{input}</form> : input}
      <output>{value}</output>
    </>
  )
}

/** Brauzer "5000-6000" kabi matn uchun qiymatni "" qilib beradi va badInput'ni yoqadi; jsdom buni bilmaydi */
function typeNotANumber() {
  const input = screen.getByLabelText("Summa")
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: "" } })
  Object.defineProperty(input, "validity", { configurable: true, value: { badInput: true } })
  expect(screen.getByRole("status").textContent).toBe("")
  return input
}

describe("Input", () => {
  beforeEach(() => {
    Object.defineProperty(document, "execCommand", { configurable: true, value: insertText })
  })

  afterEach(() => {
    cleanup()
    insertText.mockReset()
    Reflect.deleteProperty(document, "execCommand")
  })

  it("keeps letters and spaces out of a number field", () => {
    render(<Input type="number" aria-label="Summa" />)

    expect(["5", "-", ".", ",", "\n"].map(type)).toEqual([false, false, false, false, false])
    expect(["x", "e", " x"].map(type)).toEqual([true, true, true])
    expect(insertText).not.toHaveBeenCalled()
  })

  it("keeps only the number from pasted text", () => {
    render(<Input type="number" aria-label="Summa" />)

    expect(type("7 500 000 so'm")).toBe(true)
    expect(insertText).toHaveBeenCalledExactlyOnceWith("insertText", false, "7500000")
  })

  it("leaves a pasted scientific number as it is", () => {
    render(<Input type="number" aria-label="Summa" />)

    expect(type("7.5E+07")).toBe(false)
  })

  it("inserts dropped text into the number field, not into the focused one", () => {
    render(
      <>
        <textarea autoFocus />
        <Input type="number" aria-label="Summa" />
      </>
    )
    insertText.mockImplementation(() => expect(document.activeElement).toBe(screen.getByLabelText("Summa")))

    expect(type("7 500 000")).toBe(true)
    expect(insertText).toHaveBeenCalledTimes(1)
  })

  it("returns the previous number when the typed text is not a number", () => {
    render(<SavedNumber />)

    fireEvent.blur(typeNotANumber())

    expect(screen.getByRole("status").textContent).toBe("5000")
  })

  it("leaves a form to the browser's own validation", () => {
    render(<SavedNumber inForm />)

    fireEvent.blur(typeNotANumber())

    expect(screen.getByRole("status").textContent).toBe("")
  })

  it("does not touch other fields", () => {
    render(<Input aria-label="Summa" />)

    expect(type("5 mln")).toBe(false)
  })
})
