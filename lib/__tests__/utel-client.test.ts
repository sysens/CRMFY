import { afterEach, describe, expect, it, vi } from "vitest"

import { utelListPsUsers } from "@/lib/server/utel/client"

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
})
