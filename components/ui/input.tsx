import * as React from "react"

import { cn } from "@/lib/utils"

// Firefox raqam maydoniga harf va bo'sh joyni ham yozdiradi (Bugzilla 1398528): ular kiritilayotganda tashlanadi
function keepNumber(event: React.InputEvent<HTMLInputElement>) {
  // Jadvaldan nusxalangan "7.5E+07" butun raqam: undan "E+" olib tashlansa, 7.507 bo'lib qoladi
  if (/^-?\d+([.,]\d+)?e[+-]?\d+$/i.test(event.data.trim())) return
  const number = event.data.replace(/[^\d.,\r\n-]/g, "")
  if (number === event.data) return
  event.preventDefault()
  if (!number) return
  // execCommand fokusdagi maydonga yozadi, matn sudrab tashlanganda esa fokus hali boshqa joyda bo'ladi
  event.currentTarget.focus()
  document.execCommand("insertText", false, number)
}

// Fokus bir vaqtda faqat bitta maydonda bo'ladi, shuning uchun bitta qiymat yetarli
let numberOnFocus = ""

// "5000-6000" yoki "7.500.000" raqam emas: brauzer qiymatni "" deb beradi va saqlangan raqam o'chib ketardi.
// Shunda oldingi raqam qaytadi. <form> ichida esa yuborishni brauzerning o'z ogohlantirishi to'xtatadi.
function restoreNumber(input: HTMLInputElement) {
  if (!input.validity.badInput || input.form) return
  // input.value = ... dan keyin React onChange'ni chaqirmaydi, prototipdagi setter'dan keyin chaqiradi
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, numberOnFocus)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

const numberProps: React.ComponentProps<"input"> = {
  onBeforeInput: keepNumber,
  onFocusCapture: (event) => {
    numberOnFocus = event.currentTarget.value
  },
  onBlurCapture: (event) => restoreNumber(event.currentTarget),
}

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      {...(type === "number" ? numberProps : undefined)}
      className={cn(
        "file:text-neutral-950 dark:file:text-neutral-50 dark:text-neutral-50 placeholder:text-neutral-500 dark:placeholder:text-neutral-400 selection:bg-primary selection:text-white dark:bg-input/30 border-input h-8 w-full min-w-0 rounded-md border bg-transparent px-2.5 py-1 text-sm shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-xs file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-2",
        "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Input }
