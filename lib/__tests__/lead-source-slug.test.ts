import { expect, it, vi } from "vitest"

vi.mock("@/lib/server/db", () => ({ prisma: {} }))

import { slugifyLeadSource } from "@/lib/server/lead-sources"

it("har xil nomlar har xil slug oladi, eski sluglar o'zgarmaydi", () => {
  expect(slugifyLeadSource("Реклама 1")).toBe("реклама-1")
  expect(slugifyLeadSource("Сайт 1")).toBe("сайт-1")
  expect(slugifyLeadSource(" Do'st tavsiyasi! ")).toBe("do-st-tavsiyasi")
  expect(slugifyLeadSource("Doʻst")).toBe("do-st")
  expect(slugifyLeadSource("LinkedIn Ads")).toBe("linkedin-ads")
  expect(slugifyLeadSource("!!!")).toBe("")
})
