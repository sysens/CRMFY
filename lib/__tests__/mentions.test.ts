import { expect, it } from "vitest"

import { addMention, encodeMentions, formatMentions, parseMentions } from "@/lib/shared/mentions"

it("turns the visible names back into the stored form", () => {
  const stored = "Salom @[Ali](u-1), @[Ali Valiyev](u-2) va @[O'g'il (HR)](u-3)!"

  expect(formatMentions(stored)).toBe("Salom @Ali, @Ali Valiyev va @O'g'il (HR)!")
  expect(encodeMentions(formatMentions(stored), parseMentions(stored))).toBe(stored)
})

it("keeps two employees with the same name apart and leaves other words alone", () => {
  const members = [
    { id: "u-1", name: "Ali" },
    { id: "u-2", name: "Ali" },
  ]
  expect(encodeMentions("@Alisher, @Ali va @Ali", members)).toBe("@Alisher, @[Ali](u-1) va @[Ali](u-2)")
  // Matndan o'chirilgan xodim xabar olmaydi
  expect(encodeMentions("ismsiz", members)).toBe("ismsiz")
})

it.each(["@[Ali](u-1)ga ayting", "@[Ali](u-1)larga", "@[Ali](u-1)dek, @Alisher"])("keeps a mention with an Uzbek suffix: %s", (stored) => {
  expect(encodeMentions(formatMentions(stored), parseMentions(stored))).toBe(stored)
})

it("forgets an employee deleted from the text when a namesake is chosen", () => {
  const first = { id: "u-1", name: "Ali" }
  const second = { id: "u-2", name: "Ali" }

  expect(addMention([first], "", second)).toEqual([second])
  expect(addMention([first], "@Ali va ", second)).toEqual([first, second])
})
