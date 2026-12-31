import { expect, it } from "vitest"

import { searchTemplates } from "@/components/inbox/hooks/use-inbox-templates"
import type { Template } from "@/lib/types/inbox"

const template = (id: string, shortcut: string | null, body = "Matn") => ({ id, name: id, body, shortcut }) as Template
const templates = [
  template("aksiya", null, "Assalomu alaykum! Bugun chegirma."),
  template("salomlashish", "/salomlar"),
  template("salom", "/Salom"),
  template("narx", "narx"),
]
const search = (query: string) => searchTemplates(templates, query).map((item) => item.id)

it("aniq qisqartma birinchi, keyin shu bilan boshlanadigani, keyin matn mosligi", () => {
  expect(search("/salom")).toEqual(["salom", "salomlashish", "aksiya"])
  expect(search("/narx")).toEqual(["narx"])
})

it("faqat slash yozilganda tartib o'zgarmaydi, slashsiz matnda ro'yxat ochilmaydi", () => {
  expect(search("/")).toEqual(["aksiya", "salomlashish", "salom", "narx"])
  expect(search("salom")).toEqual([])
})
