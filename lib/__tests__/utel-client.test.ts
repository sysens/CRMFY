import { afterEach, describe, expect, it, vi } from "vitest"

import { utelListPsUsers, utelListWebhooks } from "@/lib/server/utel/client"

describe("Utel API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("reads ps users from docs-style result array", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "success",
            code: 200,
            result: [
              {
                id: 101,
                title: "Operator 1",
                username: "101",
                password: "secret123",
                state: ["available"],
                reachable: true,
              },
            ],
            message: "Ok",
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      ),
    )

    const users = await utelListPsUsers({
      apiBaseUrl: "https://api.example.utel.uz/api/v1",
      token: "token",
    })

    expect(users).toHaveLength(1)
    expect(users[0]).toMatchObject({
      id: 101,
      title: "Operator 1",
      username: "101",
      password: "secret123",
      state: ["available"],
      reachable: true,
    })
  })

  // Ro'yxat PUT bilan to'liq almashtiriladi: o'qib bo'lmagan javob "bo'sh" deb olinsa, boshqa webhook'lar o'chadi.
  it("reads the documented webhook list and refuses an unknown answer", async () => {
    const list = (body: unknown) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } })),
      )
      return utelListWebhooks({ apiBaseUrl: "https://api.example.utel.uz/api/v1", token: "token" })
    }
    const other = { url: "https://other.example/hook" }

    await expect(list({ status: "success", code: 200, result: [other] })).resolves.toEqual([other])
    await expect(list({ status: "success", code: 200, result: null })).resolves.toEqual([])
    await expect(list({ status: "success", code: 200 })).rejects.toThrow(/unexpected format/)
  })
})
