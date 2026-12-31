import { expect, it } from "vitest"

import { getPageTitle } from "../page-titles"

it.each([
  ["/deals", "Bitimlar"],
  ["/admin/trash", "Savatcha"],
  ["/settings/universities", "Universitetlar"],
  ["/settings/users", "Sozlamalar"],
  // "/admin" bilan boshlansa ham boshqa bo'lim
  ["/administrator", "Tizim admini"],
  ["", "Ish stoli"],
])("names the page %s", (path, title) => {
  expect(getPageTitle(path)).toBe(title)
})
