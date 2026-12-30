import { afterEach, describe, expect, it, vi } from "vitest"

import { utelGetCallHistory, utelListPsUsers, utelListWebhooks, utelTestConnection } from "@/lib/server/utel/client"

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

  it.each(["<html>502</html>", "", JSON.stringify({ status: "success", code: 200 })])(
    "explains an answer without a list instead of failing on it (%s)",
    async (body) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(body)))
      const account = { apiBaseUrl: "https://api.example.utel.uz/api/v1", token: "token" }

      await expect(utelListPsUsers(account)).rejects.toThrow(/Utel kutilmagan javob qaytardi/)
      await expect(utelGetCallHistory(account)).rejects.toThrow(/Utel kutilmagan javob qaytardi/)
    },
  )

  it("describes a failed login in Uzbek without the provider's own text", async () => {
    const login = { subdomain: "cc999", email: "pbx@example.com", password: "wrong" }
    const answer = (status: number) =>
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "Unauthenticated." }), { status })))

    answer(401)
    await expect(utelTestConnection(login)).resolves.toEqual({
      ok: false,
      error: "Utel login yoki parolni qabul qilmadi. Email va parolni tekshirib, qayta urinib ko'ring.",
    })
    answer(500)
    await expect(utelTestConnection(login)).resolves.toEqual({
      ok: false,
      error: "Utel serveriga ulanib bo'lmadi. Subdomenni tekshirib, qayta urinib ko'ring.",
    })
  })
})
