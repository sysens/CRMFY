import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { FormattedMessageText } from "../FormattedMessageText"

/** HTML without attributes and plain spans: "<strong>a <em>b</em></strong>" */
const render = (text: string) =>
  renderToStaticMarkup(<FormattedMessageText text={text} />)
    .replace(/<\/?span[^>]*>/g, "")
    .replace(/<(\w+) [^>]*>/g, "<$1>")

describe("FormattedMessageText", () => {
  it.each([
    "ali_karim_2000@gmail.com",
    "login: ali_vali_99, instagram: _nodira_",
    "3*4*5=60, 3 * 4 * 5",
    "~100 yoki ~200",
    "o`qish va o`rganish",
    "F.I.Sh: ____ yosh: ____",
    "* birinchi\n* ikkinchi",
    "*1 oy\n*2 oy",
    "**Tele**gram",
  ])("leaves customer text as it is: %s", (text) => {
    expect(render(text)).toBe(text)
  })

  it.each([
    ["**Kurs narxi:\n500 000**", "<strong>Kurs narxi:\n500 000</strong>"],
    ["**hello *world***", "<strong>hello <em>world</em></strong>"],
    ["***matn***", "<strong><em>matn</em></strong>"],
    ["***matn** yana*", "<em><strong>matn</strong> yana</em>"],
    ["__~eski~ narx__", "<u><s>eski</s> narx</u>"],
    ["`a*b*c`", "<code>a*b*c</code>"],
    ["**[Sayt](https://a.uz)**", "<strong><a>Sayt</a></strong>"],
    ["[**https://a.uz**](https://a.uz)", "<a><strong>https://a.uz</strong></a>"],
    ["Kod:\n```\nif (a) {\n  b = *c*\n}\n```\nTamom", "Kod:\n<pre><code>if (a) {\n  b = *c*\n}</code></pre>Tamom"],
    ["> **bir\n> ikki**\njavob", "<blockquote><strong>bir\nikki</strong></blockquote>javob"],
  ])("formats %s", (text, html) => {
    expect(render(text)).toBe(html)
  })
})
