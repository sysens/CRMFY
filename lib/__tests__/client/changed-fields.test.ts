import { describe, expect, it } from "vitest"

import { pickChanged } from "@/lib/client/changed-fields"

describe("pickChanged", () => {
  it("faqat o'zgargan maydonlarni qaytaradi", () => {
    expect(pickChanged({ name: "Ali", phone: "+998901234567" }, { name: "Vali", phone: "+998901234567" })).toEqual({
      name: "Vali",
    })
  })

  it("formada bir xil ko'rinadigan qiymatlarni o'zgarish demaydi", () => {
    const saved = { email: null, active: null, tags: null, age: 5, file: { url: "/a.pdf" } }
    expect(pickChanged(saved, { email: "", active: false, tags: [], age: "5", file: { url: "/a.pdf" }, note: "" })).toEqual({})
  })

  it("tozalangan va belgisi olingan maydonni yuboradi", () => {
    expect(pickChanged({ email: "a@b.uz", active: true, tags: ["x"], age: 0 }, { email: null, active: false, tags: [], age: "" })).toEqual({
      email: null,
      active: false,
      tags: [],
      age: "",
    })
  })
})
