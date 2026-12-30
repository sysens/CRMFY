import { describe, expect, it } from "vitest"

import { apostrophesToLikeWildcard, buildContactSearchWhere, phoneSearchDigits } from "@/lib/server/contact-search"

describe("phoneSearchDigits", () => {
  it("strips the formatting people type into a phone number", () => {
    expect(phoneSearchDigits("+998 (90) 123-45-67")).toBe("998901234567")
    expect(phoneSearchDigits("90 123")).toBe("90123")
  })

  it("leaves everything that is not a phone number alone", () => {
    expect(phoneSearchDigits("Ali 90")).toBeNull()
    expect(phoneSearchDigits("ali@test.com")).toBeNull()
    expect(phoneSearchDigits("+")).toBeNull()
  })
})

describe("buildContactSearchWhere", () => {
  it("searches name, email, phone digits and messenger accounts", () => {
    expect(buildContactSearchWhere(" +998 90 123 ")).toEqual({
      OR: [
        { name: { contains: "+998 90 123", mode: "insensitive" } },
        { email: { contains: "+998 90 123", mode: "insensitive" } },
        { phone: { contains: "99890123" } },
        {
          identities: {
            some: {
              OR: [
                { externalId: { contains: "+998 90 123", mode: "insensitive" } },
                { username: { contains: "+998 90 123", mode: "insensitive" } },
                { phone: { contains: "99890123" } },
              ],
            },
          },
        },
      ],
    })
  })

  it("finds a Telegram username typed with @", () => {
    expect(JSON.stringify(buildContactSearchWhere("@ali_v"))).toContain('"username":{"contains":"ali_v"')
  })

  it("finds a name whichever apostrophe it was saved with", () => {
    const names = (buildContactSearchWhere("G'ulom").OR ?? []).flatMap((clause) =>
      clause.name && typeof clause.name === "object" ? [clause.name.contains] : []
    )
    expect(names).toEqual(expect.arrayContaining(["G'ulom", "G\u02BBulom", "G\u2018ulom", "G\u2019ulom"]))
    expect(apostrophesToLikeWildcard("%g\u02BBulom%")).toBe("%g_ulom%")
  })
})
