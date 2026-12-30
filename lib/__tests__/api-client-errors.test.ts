import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const toast = vi.hoisted(() => ({ error: vi.fn(), warning: vi.fn() }))
vi.mock("sonner", () => ({ toast }))

const assign = vi.fn()
const json = (body: unknown, status = 200) => Response.json(body, { status })

/** `/api/auth/session` alohida javob beradi, qolgan so'rovlar `response` ni oladi */
function stubFetch(response: () => Response, authenticated = true) {
  const fetchMock = vi.fn(async (url: string) =>
    url === "/api/auth/session" ? json({ authenticated }) : response()
  )
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

function stubPage(pathname: string, search = "") {
  vi.stubGlobal("window", { location: { pathname, search, assign } })
}

async function requestError(response: () => Response, authenticated = true) {
  const fetchMock = stubFetch(response, authenticated)
  const { api, ApiError } = await import("@/lib/client/api")
  const error = await api.request("/api/deals").catch((err: unknown) => err)
  expect(error).toBeInstanceOf(ApiError)
  return { error: error as InstanceType<typeof ApiError>, fetchMock }
}

describe("api.request xatolari", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubPage("/deals", "?pipelineId=p1")
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    ["Siz kontaktni boshqa xodimga biriktira olmaysiz", "Siz kontaktni boshqa xodimga biriktira olmaysiz"],
    ["Faqat admin sozlashi mumkin", "Faqat admin sozlashi mumkin"],
    ["Only admins can send SMS", "Sizda bu amalni bajarish huquqi yo'q."],
    ["Missing permission: workspace:manage", "Sizda ish maydoni bo'limini boshqarish huquqi yo'q."],
    [undefined, "Sizda bu amalni bajarish huquqi yo'q."],
  ])("403 %s -> %s", async (serverText, shown) => {
    const { error } = await requestError(() => json({ error: serverText }, 403))
    expect(error.message).toBe(shown)
    // Xabarni chaqiruvchi ko'rsatadi, aks holda u ikki marta chiqadi
    expect(toast.warning).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("noto'g'ri maydonlar haqida inglizcha matnni ko'rsatmaydi", async () => {
    const { error } = await requestError(() => json({ error: "Invalid body" }, 400))
    expect(error.message).toBe("Maydonlar noto'g'ri to'ldirilgan.")
  })

  it("sessiya tugaganda bir marta login sahifasiga, joriy manzil bilan qaytaradi", async () => {
    const { error } = await requestError(() => json({ error: "Unauthorized" }, 401), false)
    expect(error.message).toBe("Sessiya muddati tugadi, qayta kiring")

    const { api } = await import("@/lib/client/api")
    await api.request("/api/leads").catch(() => undefined)

    await vi.waitFor(() => expect(assign).toHaveBeenCalled())
    expect(assign.mock.calls).toEqual([["/login?expired=1&returnUrl=%2Fdeals%3FpipelineId%3Dp1"]])
  })

  it("sessiya tirik bo'lsa 401 sahifani almashtirmaydi", async () => {
    const { error, fetchMock } = await requestError(() => json({ error: "Joriy parol noto'g'ri" }, 401))
    expect(error.message).toBe("Joriy parol noto'g'ri")
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/auth/session", expect.anything()))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(assign).not.toHaveBeenCalled()
  })

  it("login sahifasidagi 401 qayta yo'naltirmaydi", async () => {
    stubPage("/login")
    const { fetchMock } = await requestError(() => json({ error: "Unauthorized" }, 401), false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(assign).not.toHaveBeenCalled()
  })

  it("fetchWithCsrf ham sessiya tugaganini sezadi va javobni qaytaradi", async () => {
    stubFetch(() => json({ error: "Unauthorized" }, 401), false)
    const { fetchWithCsrf } = await import("@/lib/client/fetch-with-csrf")
    const response = await fetchWithCsrf("/api/contacts/1")
    expect(response.status).toBe(401)
    await vi.waitFor(() => expect(assign).toHaveBeenCalledTimes(1))
  })
})
