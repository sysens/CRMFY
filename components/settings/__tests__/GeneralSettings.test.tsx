import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import GeneralSettings from "@/components/settings/GeneralSettings"
import { api } from "@/lib/client/api"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock("sonner", () => ({ toast }))
vi.mock("@/components/settings/AppearanceAccentSettings", () => ({ default: () => null, AppearanceAccentSettings: () => null }))

const request = vi.spyOn(api, "request")
const upload = vi.spyOn(api.upload, "file")
let loadOk: boolean

const pickAvatar = () => {
  const input = document.querySelector<HTMLInputElement>("#avatar-upload")!
  // jsdom file input qiymatini o'zi yozib bo'lmaydi — tozalanganini kuzatish uchun value almashtiriladi
  let value = "C:\\fakepath\\men.png"
  Object.defineProperty(input, "value", { configurable: true, get: () => value, set: (next: string) => { value = next } })
  fireEvent.change(input, { target: { files: [new File(["x"], "men.png", { type: "image/png" })] } })
  return input
}

describe("GeneralSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    loadOk = true
    request.mockResolvedValue({} as never)
    upload.mockResolvedValue({ url: "https://cdn.test/men.png" })
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        !loadOk
          ? Response.json({ error: "Server xatosi" }, { status: 500 })
          : url === "/api/me"
            ? Response.json({
                user: { name: "Ali", email: "ali@test.uz", dashboardConfig: { backgroundImageUrl: "https://cdn.test/fon.png" } },
              })
            : Response.json({ workspace: { name: "Markaz" } })
      )
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("yuklash xatosida bo'sh forma o'rniga qayta urinishni taklif qiladi", async () => {
    loadOk = false
    render(<GeneralSettings userRole="admin" canEditSettings />)

    const retry = await screen.findByRole("button", { name: "Qayta urinish" })
    expect(screen.queryByLabelText("Ish maydoni nomi")).toBeNull()

    loadOk = true
    fireEvent.click(retry)
    expect(await screen.findByLabelText("Ish maydoni nomi")).toHaveValue("Markaz")
  })

  it("bo'sh ish maydoni nomini 'saqlandi' demaydi", async () => {
    render(<GeneralSettings userRole="admin" canEditSettings />)
    fireEvent.change(await screen.findByLabelText("Ish maydoni nomi"), { target: { value: "  " } })
    fireEvent.click(screen.getByRole("button", { name: /saqlash/i }))

    expect(toast.error).toHaveBeenCalledWith("Ish maydoni nomini kiriting")
    expect(request).not.toHaveBeenCalled()
  })

  it("profil rasmini yuklangan zahoti saqlaydi, xatodan keyin shu faylni qayta tanlash mumkin", async () => {
    render(<GeneralSettings userRole="Operator" canEditSettings={false} />)
    await screen.findByLabelText("Ish maydoni nomi")

    pickAvatar()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Profil rasmi saqlandi"))
    expect(request).toHaveBeenCalledWith("/api/me", {
      method: "PATCH",
      body: JSON.stringify({ avatarUrl: "https://cdn.test/men.png" }),
    })

    upload.mockRejectedValue(new Error("Fayl juda katta"))
    const input = pickAvatar()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Fayl juda katta"))
    await waitFor(() => expect(input.value).toBe(""))
  })

  it("umumiy saqlash eski rasm manzillarini yubormaydi va ekrandagi rasmni almashtirmaydi", async () => {
    request.mockResolvedValue({ user: { name: "Ali", email: "ali@test.uz", avatarUrl: null, dashboardConfig: {} } } as never)
    render(<GeneralSettings userRole="Operator" canEditSettings={false} />)
    await screen.findByLabelText("Ish maydoni nomi")
    fireEvent.click(screen.getByRole("button", { name: /saqlash/i }))

    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    const body = JSON.parse((request.mock.calls[0][1] as RequestInit).body as string)
    expect(body).not.toHaveProperty("avatarUrl")
    expect(body.dashboardConfig).not.toHaveProperty("backgroundImageUrl")
    expect(screen.getByRole("button", { name: "Olib tashlash" })).toBeInTheDocument()
  })

  it("emailni o'zgartirish uchun joriy parolni so'raydi va yuboradi", async () => {
    render(<GeneralSettings userRole="Operator" canEditSettings={false} />)
    const email = await screen.findByLabelText("Email manzili")
    expect(screen.queryByLabelText("Joriy parol")).toBeNull()

    fireEvent.change(email, { target: { value: "yangi@test.uz" } })
    fireEvent.click(screen.getByRole("button", { name: /saqlash/i }))
    expect(toast.error).toHaveBeenCalledWith("Parol yoki emailni o'zgartirish uchun joriy parolni kiriting")
    expect(request).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText("Joriy parol"), { target: { value: "eski-parol" } })
    fireEvent.click(screen.getByRole("button", { name: /saqlash/i }))
    await waitFor(() => expect(request).toHaveBeenCalled())
    expect(JSON.parse((request.mock.calls[0][1] as RequestInit).body as string)).toMatchObject({
      email: "yangi@test.uz",
      currentPassword: "eski-parol",
    })
  })

  it("fon rasmini o'chirish saqlanmasa, rasm ekranda qoladi", async () => {
    request.mockRejectedValue(new Error("Server xatosi"))
    render(<GeneralSettings userRole="Operator" canEditSettings={false} />)
    fireEvent.click(await screen.findByRole("button", { name: "Olib tashlash" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Server xatosi"))
    expect(screen.getByRole("button", { name: "Olib tashlash" })).toBeInTheDocument()
  })
})
