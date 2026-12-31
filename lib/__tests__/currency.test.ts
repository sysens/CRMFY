import { expect, it } from "vitest"

import { formatAnalyticsMoney } from "@/components/analytics/analytics-client"
import { formatMoneyFromCents } from "@/components/dashboard/dashboard-currency"
import { formatCurrencyTotals } from "@/components/deals/utils/formatters"
import { formatCurrencyValue } from "@/lib/currency"

it("shows dollars with the same sign on every page", () => {
  expect(formatCurrencyValue(1251, "USD")).not.toContain("US$")
  expect(formatCurrencyValue(1251, "USD")).toContain("$")
  // "$" bilan adashmasin
  expect(formatCurrencyValue(1251, "CAD")).toMatch(/CA\$|CAD/)
})

it("writes so'm the same way on the dashboard, the deals board and in analytics", () => {
  const plain = (value: string) => value.replace(/\s/g, " ")
  for (const text of [
    formatCurrencyValue(1500, "UZS"),
    formatCurrencyValue(1500, "UZS", { locale: "en-US", minimumFractionDigits: 0, maximumFractionDigits: 0 }),
    formatMoneyFromCents(150000, "UZS"),
    formatCurrencyTotals({ UZS: 150000 }),
    formatAnalyticsMoney(1500, "UZS"),
  ]) {
    expect(plain(text)).toBe("1 500 so'm")
  }
  expect(plain(formatCurrencyValue(1234.5, "UZS"))).toBe("1 234,5 so'm")
  expect([1500, 1500000, 2.3e9, 4e12].map((sum) => plain(formatAnalyticsMoney(sum, "UZS", { compact: true })))).toEqual([
    "1,5 ming so'm",
    "1,5 mln so'm",
    "2,3 mlrd so'm",
    "4 trln so'm",
  ])
  expect(formatAnalyticsMoney(1500000, "UZS", { compact: true })).toBe(formatMoneyFromCents(150000000, "UZS", { compact: true }))
  expect(formatCurrencyValue(1500, "RUB", { locale: "en-US" })).toBe("RUB\u00a01,500.00")
})
