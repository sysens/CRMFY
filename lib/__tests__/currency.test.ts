import { expect, it } from "vitest"

import { formatCurrencyValue } from "@/lib/currency"

it("shows dollars with the same sign on every page", () => {
  expect(formatCurrencyValue(1251, "USD")).not.toContain("US$")
  expect(formatCurrencyValue(1251, "USD")).toContain("$")
  // "$" bilan adashmasin
  expect(formatCurrencyValue(1251, "CAD")).toMatch(/CA\$|CAD/)
})
