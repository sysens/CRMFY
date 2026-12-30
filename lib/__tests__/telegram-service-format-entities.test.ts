import { Api } from "telegram"
import { describe, expect, it } from "vitest"

import { formatTelegramEntitiesToMarkdown } from "../../telegram-service/utils/format-entities"

type RangeEntity = new (args: { offset: number; length: number }) => Api.TypeMessageEntity

/** Entity over the first occurrence of `part` in `text`. */
function over(text: string, part: string, Entity: RangeEntity) {
  return new Entity({ offset: text.indexOf(part), length: part.length })
}

describe("formatTelegramEntitiesToMarkdown", () => {
  it("closes and reopens marks at every line and leaves outer spaces out", () => {
    const text = "Kurs narxi: \n\n500 000 so'm"
    expect(formatTelegramEntitiesToMarkdown(text, [over(text, text, Api.MessageEntityBold)])).toBe(
      "**Kurs narxi:** \n\n**500 000 so'm**"
    )
  })

  it.each([
    ["inside", "hello world", "hello world", "world", "**hello *world***"],
    ["same range", "matn", "matn", "matn", "***matn***"],
    ["overlapping", "bir ikki uch", "bir ikki", "ikki uch", "**bir *ikki*** uch"],
  ])("nests italic in bold: %s", (_name, text, bold, italic, expected) => {
    const entities = [over(text, bold, Api.MessageEntityBold), over(text, italic, Api.MessageEntityItalic)]
    expect(formatTelegramEntitiesToMarkdown(text, entities)).toBe(expected)
  })

  it("keeps formatting inside quotes and links", () => {
    const text = "bir\nikki sayt"
    const entities = [
      over(text, "bir", Api.MessageEntityBold),
      over(text, "bir\nikki", Api.MessageEntityBlockquote as unknown as RangeEntity),
      new Api.MessageEntityTextUrl({ offset: text.indexOf("sayt"), length: 4, url: "https://a.uz" }),
      over(text, "sayt", Api.MessageEntityItalic),
    ]
    expect(formatTelegramEntitiesToMarkdown(text, entities)).toBe("> **bir**\n> ikki [*sayt*](https://a.uz)")
  })

  it("puts a link inside bold text that ends with it", () => {
    const text = "Narx: link bu yerda"
    const entities = [
      over(text, "Narx: link", Api.MessageEntityBold),
      new Api.MessageEntityTextUrl({ offset: text.indexOf("link"), length: 4, url: "https://a.uz" }),
    ]
    expect(formatTelegramEntitiesToMarkdown(text, entities)).toBe("**Narx: [link](https://a.uz)** bu yerda")
  })

  it("does not put marks where the inbox would show them as text", () => {
    const word = "Telegram"
    expect(formatTelegramEntitiesToMarkdown(word, [over(word, "Tele", Api.MessageEntityBold)])).toBe(word)
    const sum = "3*4*5"
    expect(formatTelegramEntitiesToMarkdown(sum, [over(sum, sum, Api.MessageEntityBold)])).toBe(sum)
  })

  it("keeps a code block whole", () => {
    const text = "Kod:\na = 1\n\nb = 2"
    const pre = new Api.MessageEntityPre({ offset: 5, length: text.length - 5, language: "" })
    expect(formatTelegramEntitiesToMarkdown(text, [pre])).toBe("Kod:\n```a = 1\n\nb = 2```")
  })
})
