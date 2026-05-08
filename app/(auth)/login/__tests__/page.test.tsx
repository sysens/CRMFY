import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

import { LoginForm } from "../components/LoginForm"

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

    expect(screen.getByText("Ta'lim agentligingiz hisobiga kiring")).toBeInTheDocument()
    expect(screen.getByLabelText("Email manzili")).toBeInTheDocument()
    expect(screen.getByLabelText("Parol")).toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: "Meni eslab qol" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Parolni unutdingizmi?" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Tizimga kirish" })).toBeInTheDocument()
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

  it("csrf token bo'lmasa submit disabled bo'ladi", () => {
    setupHookMocks({
      csrfToken: "",
    })

    render(<LoginForm />)

    expect(screen.getByRole("button", { name: "Tizimga kirish" })).toBeDisabled()
  })
})
