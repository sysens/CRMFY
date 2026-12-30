import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

import { showSessionNotification } from "@/lib/client/session-notifications"

import { LoginForm } from "../components/LoginForm"
import LoginPage from "../page"

import type { LoginFormData, LoginFormErrors } from "../types"
import type { PasswordStrengthResult } from "../types"

const mockPush = vi.fn()
const mockRefresh = vi.fn()
const mockSetFormData = vi.fn()
const mockSetShowPassword = vi.fn()
const mockSetCapsLockOn = vi.fn()
const mockSetEmailTouched = vi.fn()
const mockFetchCsrfToken = vi.fn()
const mockHandleSubmit = vi.fn()
const mockDismissError = vi.fn()
const mockCopyErrorToClipboard = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({
    push: mockPush,
    refresh: mockRefresh,
  })),
}))

vi.mock("@/lib/client/session-notifications", () => ({
  clearSessionNotification: vi.fn(),
  showSessionNotification: vi.fn(),
}))

vi.mock("../hooks/useCsrfToken", () => ({
  useCsrfToken: vi.fn(),
}))

vi.mock("../hooks/useSessionCheck", () => ({
  useSessionCheck: vi.fn(),
}))

vi.mock("../hooks/useOnlineStatus", () => ({
  useOnlineStatus: vi.fn(),
}))

vi.mock("../hooks/useRetryTimer", () => ({
  useRetryTimer: vi.fn(),
}))

vi.mock("../hooks/useLocalBruteForce", () => ({
  useLocalBruteForce: vi.fn(),
}))

vi.mock("../hooks/useLoginForm", () => ({
  useLoginForm: vi.fn(),
}))

vi.mock("../hooks/useEmailValidation", () => ({
  useEmailValidation: vi.fn(),
}))

vi.mock("../hooks/usePasswordStrength", () => ({
  usePasswordStrength: vi.fn(),
}))

vi.mock("../hooks/useLoginSubmit", () => ({
  useLoginSubmit: vi.fn(),
}))

vi.mock("../hooks/useMultiTabSync", () => ({
  useMultiTabSync: vi.fn(),
}))

import { useCsrfToken } from "../hooks/useCsrfToken"
import { useSessionCheck } from "../hooks/useSessionCheck"
import { useOnlineStatus } from "../hooks/useOnlineStatus"
import { useRetryTimer } from "../hooks/useRetryTimer"
import { useLocalBruteForce } from "../hooks/useLocalBruteForce"
import { useLoginForm } from "../hooks/useLoginForm"
import { useEmailValidation } from "../hooks/useEmailValidation"
import { usePasswordStrength } from "../hooks/usePasswordStrength"
import { useLoginSubmit } from "../hooks/useLoginSubmit"
import { useMultiTabSync } from "../hooks/useMultiTabSync"

function createDefaultFormData(): LoginFormData {
  return {
    email: "",
    password: "",
    rememberMe: false,
  }
}

function createPasswordStrength(): PasswordStrengthResult {
  return {
    strength: "weak",
    score: 0,
    color: "text-neutral-500 dark:text-neutral-400",
    feedback: [],
  }
}

function setupHookMocks(overrides?: {
  csrfToken?: string
  csrfError?: boolean
  csrfLoading?: boolean
  checkingSession?: boolean
  isOnline?: boolean
  retryAfter?: number
  localBlocked?: boolean
  remainingTime?: number
  formData?: LoginFormData
  showPassword?: boolean
  capsLockOn?: boolean
  emailTouched?: boolean
  emailValidation?: { valid: boolean; message?: string }
  passwordStrength?: PasswordStrengthResult
  showPasswordStrength?: boolean
  loading?: boolean
  success?: boolean
  error?: string | null
  fieldErrors?: LoginFormErrors
}) {
  vi.mocked(useCsrfToken).mockReturnValue({
    csrfToken: overrides?.csrfToken ?? "csrf-token",
    csrfError: overrides?.csrfError ?? false,
    csrfLoading: overrides?.csrfLoading ?? false,
    fetchCsrfToken: mockFetchCsrfToken,
  })

  vi.mocked(useSessionCheck).mockReturnValue({
    checkingSession: overrides?.checkingSession ?? false,
  })

  vi.mocked(useOnlineStatus).mockReturnValue({
    isOnline: overrides?.isOnline ?? true,
  })

  vi.mocked(useRetryTimer).mockReturnValue({
    retryAfter: overrides?.retryAfter ?? 0,
    setRetryAfter: vi.fn(),
  })

  vi.mocked(useLocalBruteForce).mockReturnValue({
    localAttempts: [],
    addAttempt: vi.fn(),
    clearAttempts: vi.fn(),
    localBlocked: overrides?.localBlocked ?? false,
    remainingTime: overrides?.remainingTime ?? 0,
  })

  vi.mocked(useLoginForm).mockReturnValue({
    formData: overrides?.formData ?? createDefaultFormData(),
    setFormData: mockSetFormData,
    showPassword: overrides?.showPassword ?? false,
    setShowPassword: mockSetShowPassword,
    capsLockOn: overrides?.capsLockOn ?? false,
    setCapsLockOn: mockSetCapsLockOn,
  })

  vi.mocked(useEmailValidation).mockReturnValue({
    emailTouched: overrides?.emailTouched ?? false,
    setEmailTouched: mockSetEmailTouched,
    emailValidation: overrides?.emailValidation ?? { valid: true },
  })

  vi.mocked(usePasswordStrength).mockReturnValue({
    passwordStrength: overrides?.passwordStrength ?? createPasswordStrength(),
    showPasswordStrength: overrides?.showPasswordStrength ?? false,
  })

  vi.mocked(useLoginSubmit).mockReturnValue({
    loading: overrides?.loading ?? false,
    success: overrides?.success ?? false,
    error: overrides?.error ?? null,
    fieldErrors: overrides?.fieldErrors ?? {},
    handleSubmit: mockHandleSubmit,
    dismissError: mockDismissError,
    copyErrorToClipboard: mockCopyErrorToClipboard,
  })

  vi.mocked(useMultiTabSync).mockImplementation(() => {})
}

describe("LoginForm", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupHookMocks()
  })

  it("session tekshiruv paytida formani disabled holatda ko'rsatadi", () => {
    setupHookMocks({ checkingSession: true })

    render(<LoginForm />)

    expect(screen.getByText("CRMFY")).toBeInTheDocument()
    expect(screen.getByText("Sessiya tekshirilmoqda...")).toBeInTheDocument()
    expect(screen.getByLabelText("Email manzili")).toBeDisabled()
    expect(screen.getByRole("button", { name: "Tizimga kirish" })).toBeDisabled()
  })

  it("asosiy login formani render qiladi", () => {
    render(<LoginForm />)

    expect(screen.getByText("Kompaniyangiz hisobiga kiring")).toBeInTheDocument()
    expect(screen.getByLabelText("Email manzili")).toBeInTheDocument()
    expect(screen.getByLabelText("Parol")).toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: "Meni eslab qol" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Parolni unutdingizmi?" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Hisob ochish" })).toHaveAttribute("href", "/register")
    expect(screen.getByRole("button", { name: "Tizimga kirish" })).toBeInTheDocument()
  })

  it("email xatosini maydondan chiqqandan keyin ko'rsatadi, yozish paytida emas", () => {
    const formData = { ...createDefaultFormData(), email: "a" }
    const emailValidation = { valid: false, message: "Email formati noto'g'ri" }

    setupHookMocks({ formData, emailValidation, emailTouched: false })
    const { unmount } = render(<LoginForm />)
    expect(screen.queryByText("Email formati noto'g'ri")).not.toBeInTheDocument()
    unmount()

    setupHookMocks({ formData, emailValidation, emailTouched: true })
    render(<LoginForm />)
    expect(screen.getByText("Email formati noto'g'ri")).toBeInTheDocument()
  })

  it("maydon tahrirlanganda faqat uning xatosi yo'qoladi", async () => {
    const actual = {
      form: await vi.importActual<typeof import("../hooks/useLoginForm")>("../hooks/useLoginForm"),
      email: await vi.importActual<typeof import("../hooks/useEmailValidation")>("../hooks/useEmailValidation"),
      submit: await vi.importActual<typeof import("../hooks/useLoginSubmit")>("../hooks/useLoginSubmit"),
    }
    vi.mocked(useLoginForm).mockImplementation(actual.form.useLoginForm)
    vi.mocked(useEmailValidation).mockImplementation(actual.email.useEmailValidation)
    vi.mocked(useLoginSubmit).mockImplementation(actual.submit.useLoginSubmit)
    render(<LoginForm />)
    const email = screen.getByLabelText("Email manzili")

    fireEvent.click(screen.getByRole("button", { name: "Tizimga kirish" }))
    expect(await screen.findByText("Email kiritilishi shart")).toBeInTheDocument()

    fireEvent.change(email, { target: { value: "a" } })
    expect(screen.queryByText("Email kiritilishi shart")).not.toBeInTheDocument()
    expect(screen.getByText("Parol kiritilishi shart")).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText("Parol"), { target: { value: "x" } })
    expect(screen.queryByText("Parol kiritilishi shart")).not.toBeInTheDocument()

    fireEvent.blur(email)
    expect(screen.getByText("Email formati noto'g'ri")).toBeInTheDocument()
    fireEvent.change(email, { target: { value: "al" } })
    expect(screen.queryByText("Email formati noto'g'ri")).not.toBeInTheDocument()
  })

  it("bo'sh email maydonidan chiqish xato chiqarib havolalarni surmaydi", () => {
    const { unmount } = render(<LoginForm />)
    fireEvent.blur(screen.getByLabelText("Email manzili"))
    expect(mockSetEmailTouched).not.toHaveBeenCalled()
    unmount()

    setupHookMocks({ formData: { ...createDefaultFormData(), email: "a" } })
    render(<LoginForm />)
    fireEvent.blur(screen.getByLabelText("Email manzili"))
    expect(mockSetEmailTouched).toHaveBeenCalledWith(true)
  })

  it("csrf xatosida xavfsizlik alertini ko'rsatadi", () => {
    setupHookMocks({
      csrfToken: "",
      csrfError: true,
      csrfLoading: false,
    })

    render(<LoginForm />)

    expect(screen.getByText("Xavfsizlik xatosi. Sahifani yangilang.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Qayta urinish" })).toBeInTheDocument()
  })

  it("offline bo'lsa submitni disabled qiladi va ogohlantirish chiqaradi", () => {
    setupHookMocks({ isOnline: false })

    render(<LoginForm />)

    expect(screen.getByText("Internet aloqasi yo'q")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Tizimga kirish" })).toBeDisabled()
  })

  it("hookdan kelgan error matnini ko'rsatadi", () => {
    setupHookMocks({
      error: "Invalid credentials",
    })

    render(<LoginForm />)

    expect(screen.getByText("Invalid credentials")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Xatoni nusxalash" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Xabarni yopish" })).toBeInTheDocument()
  })

  it("parol yangilangandan keyin mahalliy urinishlar hisobini tozalaydi", () => {
    const clearAttempts = vi.fn()
    vi.mocked(useLocalBruteForce).mockReturnValue({
      localAttempts: [],
      addAttempt: vi.fn(),
      clearAttempts,
      localBlocked: true,
      remainingTime: 600,
    })

    render(<LoginForm resetStatus="success" />)

    expect(clearAttempts).toHaveBeenCalledTimes(1)
  })

  it("email tasdiqlash natijasini o'zbekcha xabar bilan ko'rsatadi, xom error matnini emas", async () => {
    const success = await LoginPage({ searchParams: Promise.resolve({ verified: "success" }) })
    const { unmount } = render(success)
    expect(showSessionNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Email tasdiqlandi", type: "success" })
    )
    unmount()

    vi.mocked(showSessionNotification).mockClear()
    render(await LoginPage({ searchParams: Promise.resolve({ error: "Token expired or invalid" }) }))
    expect(showSessionNotification).toHaveBeenCalledTimes(1)
    expect(showSessionNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Email tasdiqlanmadi", type: "error" })
    )
    expect(JSON.stringify(vi.mocked(showSessionNotification).mock.calls)).not.toContain("Token expired")
  })

  it("sessiya tugagani uchun qaytarilganda sababini aytadi", async () => {
    render(await LoginPage({ searchParams: Promise.resolve({ expired: "1" }) }))
    expect(showSessionNotification).toHaveBeenCalledTimes(1)
    expect(showSessionNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Sessiya muddati tugadi", type: "warning" })
    )
  })

  it("csrf token bo'lmasa submit disabled bo'ladi", () => {
    setupHookMocks({
      csrfToken: "",
    })

    render(<LoginForm />)

    expect(screen.getByRole("button", { name: "Tizimga kirish" })).toBeDisabled()
  })
})
