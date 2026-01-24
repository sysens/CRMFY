import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom'
import LoginPage from '../page'
import { loginAction } from '@/lib/actions/auth'
import { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'

interface MockButtonProps {
  children: React.ReactNode
  type?: 'button' | 'submit' | 'reset'
  disabled?: boolean
  [key: string]: unknown
}

interface MockInputProps {
  type?: string
  value?: string
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void
  [key: string]: unknown
}

interface MockCheckboxProps {
  checked?: boolean
  onCheckedChange?: (checked: boolean) => void
  [key: string]: unknown
}

interface MockLabelProps {
  children: React.ReactNode
  htmlFor?: string
  [key: string]: unknown
}

interface MockCardProps {
  children: React.ReactNode
  [key: string]: unknown
}

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(),
}))

vi.mock('@/lib/actions/auth', () => ({
  loginAction: vi.fn(),
}))

vi.mock('@/lib/utils', () => ({
  cn: vi.fn((...classes: unknown[]) => classes.filter(Boolean).join(' ')),
}))

vi.mock('@/components/ui/button', () => ({
  Button: ({ children, type, disabled, ...props }: MockButtonProps) => (
    <button type={type} disabled={disabled} {...props}>
      {children}
    </button>
  ),
}))

vi.mock('@/components/ui/input', () => ({
  Input: ({ type, value, onChange, ...props }: MockInputProps) => (
    <input
      type={type || 'text'}
      value={value}
      onChange={(e) => onChange?.(e)}
      {...props}
    />
  ),
}))

vi.mock('@/components/ui/checkbox', () => ({
  Checkbox: ({ checked, onCheckedChange, ...props }: MockCheckboxProps) => (
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
      {...props}
    />
  ),
}))

vi.mock('@/components/ui/label', () => ({
  Label: ({ children, htmlFor, ...props }: MockLabelProps) => (
    <label htmlFor={htmlFor} {...props}>
      {children}
    </label>
  ),
}))

vi.mock('lucide-react', () => ({
  Eye: () => <div data-testid="eye-icon" />,
  EyeOff: () => <div data-testid="eye-off-icon" />,
  Loader2: () => <div data-testid="loader-icon" />,
  Mail: () => <div data-testid="mail-icon" />,
  Lock: () => <div data-testid="lock-icon" />,
}))

vi.mock('@/components/ui/card', () => ({
  Card: ({ children, ...props }: MockCardProps) => <div {...props}>{children}</div>,
  CardContent: ({ children, ...props }: MockCardProps) => <div {...props}>{children}</div>,
  CardDescription: ({ children, ...props }: MockCardProps) => <span {...props}>{children}</span>,
  CardFooter: ({ children, ...props }: MockCardProps) => <div {...props}>{children}</div>,
  CardHeader: ({ children, ...props }: MockCardProps) => <div {...props}>{children}</div>,
  CardTitle: ({ children, ...props }: MockCardProps) => <h1 {...props}>{children}</h1>,
}))

import { useRouter } from 'next/navigation'

describe('LoginPage', () => {
  let mockRouter: { push: Mock; refresh: Mock }

  beforeEach(() => {
    vi.clearAllMocks()
    mockRouter = {
      push: vi.fn(),
      refresh: vi.fn(),
    }
    vi.mocked(useRouter).mockReturnValue(mockRouter as unknown as AppRouterInstance)
  })

  describe('Form Validation', () => {
    it('should show email validation error for invalid email', async () => {
      const user = userEvent.setup()
      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'invalid-email')
      await user.type(passwordInput, 'password123')
      await user.click(submitButton)

      await waitFor(() => {
        expect(screen.getByText("Email noto'g'ri kiritildi")).toBeInTheDocument()
      })
    })

    it('should show password validation error for empty password', async () => {
      const user = userEvent.setup()
      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'test@example.com')
      await user.click(submitButton)

      await waitFor(() => {
        expect(screen.getByText('Parol kiritilishi shart')).toBeInTheDocument()
      })
    })

    it('should not show validation errors for valid input', async () => {
      const user = userEvent.setup()
      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)

      await user.type(emailInput, 'test@example.com')
      await user.type(passwordInput, 'password123')

      expect(screen.queryByText("Email noto'g'ri kiritildi")).not.toBeInTheDocument()
      expect(screen.queryByText('Parol kiritilishi shart')).not.toBeInTheDocument()
    })
  })

  describe('Form Submission', () => {
    it('should show loading state during submission', async () => {
      const user = userEvent.setup()
      vi.mocked(loginAction).mockImplementation(() => new Promise(resolve => setTimeout(resolve, 100)))

      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'test@example.com')
      await user.type(passwordInput, 'password123')
      await user.click(submitButton)

      expect(submitButton).toBeDisabled()
      expect(screen.getByTestId('loader-icon')).toBeInTheDocument()
    })

    it('should show error message when login fails', async () => {
      const user = userEvent.setup()
      vi.mocked(loginAction).mockResolvedValue({ error: 'Invalid credentials' })

      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'test@example.com')
      await user.type(passwordInput, 'password123')
      await user.click(submitButton)

      await waitFor(() => {
        expect(screen.getByText('Invalid credentials')).toBeInTheDocument()
      })
      expect(submitButton).not.toBeDisabled()
    })

    it('should redirect admin user to administrator page', async () => {
      const user = userEvent.setup()
      vi.mocked(loginAction).mockResolvedValue({
        success: true,
        isAdmin: true,
        workspace: { id: 'ws-1', name: 'Test Workspace' }
      })

      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'admin@example.com')
      await user.type(passwordInput, 'adminpass')
      await user.click(submitButton)

      await waitFor(() => {
        expect(mockRouter.push).toHaveBeenCalledWith('/administrator')
        expect(mockRouter.refresh).toHaveBeenCalled()
      })
    })

    it('should redirect regular user to dashboard', async () => {
      const user = userEvent.setup()
      vi.mocked(loginAction).mockResolvedValue({
        success: true,
        isAdmin: false,
        workspace: { id: 'ws-1', name: 'Test Workspace' }
      })

      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'user@example.com')
      await user.type(passwordInput, 'userpass')
      await user.click(submitButton)

      await waitFor(() => {
        expect(mockRouter.push).toHaveBeenCalledWith('/dashboard')
        expect(mockRouter.refresh).toHaveBeenCalled()
      })
    })

    it('should handle unexpected errors gracefully', async () => {
      const user = userEvent.setup()
      vi.mocked(loginAction).mockRejectedValue(new Error('Network error'))

      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'test@example.com')
      await user.type(passwordInput, 'password123')
      await user.click(submitButton)

      await waitFor(() => {
        expect(screen.getByText("Tizimga kirishda xatolik yuz berdi. Iltimos, qaytadan urinib ko'ring.")).toBeInTheDocument()
      })
      expect(submitButton).not.toBeDisabled()
    })
  })

  describe('Password Visibility Toggle', () => {
    it('should toggle password visibility', async () => {
      const user = userEvent.setup()
      render(<LoginPage />)

      const passwordInput = screen.getByLabelText(/parol/i)
      const toggleButton = screen.getByRole('button', { name: /toggle password visibility/i })

      expect(passwordInput).toHaveAttribute('type', 'password')

      await user.click(toggleButton)
      expect(passwordInput).toHaveAttribute('type', 'text')
      expect(screen.getByTestId('eye-icon')).toBeInTheDocument()

      await user.click(toggleButton)
      expect(passwordInput).toHaveAttribute('type', 'password')
      expect(screen.getByTestId('eye-off-icon')).toBeInTheDocument()
    })
  })

  describe('Remember Me Checkbox', () => {
    it('should include rememberMe in form data', async () => {
      const user = userEvent.setup()
      vi.mocked(loginAction).mockResolvedValue({ success: true, isAdmin: false, workspace: { id: 'ws-1', name: 'Test Workspace' } })

      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const rememberMeCheckbox = screen.getByRole('checkbox', { name: /meni eslab qol/i })
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'test@example.com')
      await user.type(passwordInput, 'password123')
      await user.click(rememberMeCheckbox)
      await user.click(submitButton)

      await waitFor(() => {
        expect(loginAction).toHaveBeenCalledWith({
          email: 'test@example.com',
          password: 'password123',
          rememberMe: true,
        })
      })
    })

    it('should default rememberMe to false', async () => {
      const user = userEvent.setup()
      vi.mocked(loginAction).mockResolvedValue({ success: true, isAdmin: false, workspace: { id: 'ws-1', name: 'Test Workspace' } })

      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'test@example.com')
      await user.type(passwordInput, 'password123')
      await user.click(submitButton)

      await waitFor(() => {
        expect(loginAction).toHaveBeenCalledWith({
          email: 'test@example.com',
          password: 'password123',
          rememberMe: false,
        })
      })
    })
  })

  describe('UI Elements', () => {
    it('should render all required form elements', () => {
      render(<LoginPage />)

      expect(screen.getByText('EduCRM')).toBeInTheDocument()
      expect(screen.getByText("Ta'lim agentligingiz hisobiga kiring")).toBeInTheDocument()
      expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
      expect(screen.getByLabelText(/parol/i)).toBeInTheDocument()
      expect(screen.getByRole('checkbox', { name: /meni eslab qol/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /kirish/i })).toBeInTheDocument()
      expect(screen.getByText("Hisobingiz yo'qmi?")).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /ro'yxatdan o'tish/i })).toBeInTheDocument()
    })

    it('should render error message styling correctly', async () => {
      const user = userEvent.setup()
      vi.mocked(loginAction).mockResolvedValue({ error: 'Login failed' })

      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'test@example.com')
      await user.type(passwordInput, 'password123')
      await user.click(submitButton)

      await waitFor(() => {
        const errorDiv = screen.getByText('Login failed')
        expect(errorDiv).toHaveClass('bg-destructive/10', 'border-destructive/20', 'text-destructive')
      })
    })
  })

  describe('Form State Management', () => {
    it('should clear previous errors on new submission', async () => {
      const user = userEvent.setup()

      vi.mocked(loginAction).mockResolvedValueOnce({ error: 'First error' })
      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.type(emailInput, 'test@example.com')
      await user.type(passwordInput, 'password123')
      await user.click(submitButton)

      await waitFor(() => {
        expect(screen.getByText('First error')).toBeInTheDocument()
      })

      vi.mocked(loginAction).mockResolvedValueOnce({ success: true, isAdmin: false, workspace: { id: 'ws-1', name: 'Test Workspace' } })
      await user.clear(emailInput)
      await user.clear(passwordInput)
      await user.type(emailInput, 'user@example.com')
      await user.type(passwordInput, 'password456')
      await user.click(submitButton)

      await waitFor(() => {
        expect(screen.queryByText('First error')).not.toBeInTheDocument()
        expect(mockRouter.push).toHaveBeenCalledWith('/dashboard')
      })
    })

    it('should clear field errors on successful validation', async () => {
      const user = userEvent.setup()
      render(<LoginPage />)

      const emailInput = screen.getByLabelText(/email/i)
      const passwordInput = screen.getByLabelText(/parol/i)
      const submitButton = screen.getByRole('button', { name: /kirish/i })

      await user.click(submitButton)
      await waitFor(() => {
        expect(screen.getByText("Email noto'g'ri kiritildi")).toBeInTheDocument()
        expect(screen.getByText('Parol kiritilishi shart')).toBeInTheDocument()
      })

      await user.type(emailInput, 'test@example.com')
      await user.type(passwordInput, 'password123')
      vi.mocked(loginAction).mockResolvedValue({ success: true, isAdmin: false, workspace: { id: 'ws-1', name: 'Test Workspace' } })

      await user.click(submitButton)

      await waitFor(() => {
        expect(screen.queryByText("Email noto'g'ri kiritildi")).not.toBeInTheDocument()
        expect(screen.queryByText('Parol kiritilishi shart')).not.toBeInTheDocument()
      })
    })
  })
})
