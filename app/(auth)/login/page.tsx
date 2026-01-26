'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Eye, EyeOff, Loader2, Mail, Lock, WifiOff, CheckCircle2 } from 'lucide-react'
import { loginAction } from '@/lib/actions/auth'
import { z } from 'zod'
import * as Sentry from '@sentry/nextjs'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

const loginSchema = z.object({
  email: z.string().email("Email noto'g'ri kiritildi"),
  password: z.string().min(1, "Parol kiritilishi shart"),
  rememberMe: z.boolean().optional(),
})

export default function LoginPage() {
  const router = useRouter()
  const [csrfToken, setCsrfToken] = useState('')
  const [formData, setFormData] = useState(() => {
    // Load saved email if "Remember Me" was checked
    if (typeof window !== 'undefined') {
      const savedEmail = localStorage.getItem('login-email')
      const rememberMe = localStorage.getItem('remember-me') === 'true'
      return { 
        email: savedEmail || '', 
        password: '', 
        rememberMe 
      }
    }
    return { email: '', password: '', rememberMe: false }
  })
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [retryAfter, setRetryAfter] = useState(0)
  const [isOnline, setIsOnline] = useState(true)
  const [checkingSession, setCheckingSession] = useState(true)
  
  const errorRef = useRef<HTMLDivElement>(null)
  const emailInputRef = useRef<HTMLInputElement>(null)
  const submitAttempted = useRef(false)

  // ✅ Check existing session on mount
  useEffect(() => {
    const checkExistingSession = async () => {
      try {
        const res = await fetch('/api/auth/session')
        if (res.ok) {
          const data = await res.json()
          if (data.authenticated) {
            router.push('/dashboard')
            return
          }
        }
      } catch (error) {
        // No session, stay on login page
      } finally {
        setCheckingSession(false)
      }
    }
    
    checkExistingSession()
  }, [router])

  // ✅ Fetch CSRF token
  useEffect(() => {
    const fetchCsrfToken = async () => {
      try {
        const res = await fetch('/api/auth/csrf')
        if (res.ok) {
          const data = await res.json()
          setCsrfToken(data.csrfToken)
        }
      } catch (error) {
        console.error('Failed to fetch CSRF token:', error)
      }
    }
    
    fetchCsrfToken()
  }, [])

  // ✅ Online/Offline detection
  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // ✅ Retry timer countdown
  useEffect(() => {
    if (retryAfter > 0) {
      const timer = setInterval(() => {
        setRetryAfter(prev => Math.max(0, prev - 1))
      }, 1000)
      return () => clearInterval(timer)
    }
  }, [retryAfter])

  // ✅ Focus error message for screen readers
  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.focus()
    }
  }, [error])

  // ✅ Clear errors on input change
  useEffect(() => {
    if (submitAttempted.current) {
      setError(null)
      setFieldErrors({})
    }
  }, [formData.email, formData.password])

  // ✅ Save email preference
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (formData.rememberMe && formData.email) {
        localStorage.setItem('login-email', formData.email)
        localStorage.setItem('remember-me', 'true')
      } else {
        localStorage.removeItem('login-email')
        localStorage.setItem('remember-me', 'false')
      }
    }
  }, [formData.rememberMe, formData.email])

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    submitAttempted.current = true
    
    // ✅ Check online status
    if (!isOnline) {
      setError("Internet aloqasi yo'q. Iltimos, tarmoqni tekshiring.")
      return
    }

    // ✅ Check retry timer
    if (retryAfter > 0) {
      setError(`Qaytadan urinish uchun ${retryAfter} soniya kuting.`)
      return
    }

    setLoading(true)
    setError(null)
    setFieldErrors({})

    const result = loginSchema.safeParse(formData)
    if (!result.success) {
      const errors: Record<string, string> = {}
      result.error.issues.forEach((issue) => {
        if (issue.path[0]) errors[issue.path[0].toString()] = issue.message
      })
      setFieldErrors(errors)
      setLoading(false)
      
      // ✅ Track validation error
      Sentry.captureMessage('Login validation failed', {
        level: 'info',
        tags: { component: 'LoginPage' },
        extra: { errors }
      })
      return
    }

    // ✅ Request timeout
    const controller = new AbortController()
    const timeoutId = setTimeout(() => {
      controller.abort()
      setError("So'rov vaqti tugadi. Iltimos, qaytadan urinib ko'ring.")
      setLoading(false)
    }, 30000)

    try {
      // ✅ Track login attempt
      Sentry.addBreadcrumb({
        category: 'auth',
        message: 'Login attempt',
        level: 'info'
      })

      const res = await loginAction({ ...formData, csrfToken })

      clearTimeout(timeoutId)

      if (res?.error) {
        setError(res.error)
        
        // ✅ Handle rate limiting
        if (res.retryAfter) {
          setRetryAfter(res.retryAfter)
        }
        
        // ✅ Track login failure
        Sentry.captureMessage('Login failed', {
          level: 'warning',
          tags: { component: 'LoginPage' },
          extra: { error: res.error }
        })
        return
      }

      if (res?.success) {
        setSuccess(true)
        
        // ✅ Track successful login
        Sentry.addBreadcrumb({
          category: 'auth',
          message: 'Login successful',
          level: 'info'
        })

        // ✅ Small delay for success feedback
        await new Promise(resolve => setTimeout(resolve, 500))
        
        if (res.isAdmin) {
          router.push('/administrator')
        } else {
          router.push('/dashboard')
        }
        router.refresh()
      }
    } catch (error) {
      clearTimeout(timeoutId)
      
      if (error instanceof Error && error.name === 'AbortError') {
        setError("So'rov bekor qilindi.")
      } else {
        setError("Tizimga kirishda xatolik yuz berdi. Iltimos, qaytadan urinib ko'ring.")
      }
      
      // ✅ Report error to Sentry
      Sentry.captureException(error, {
        tags: { component: 'LoginPage' },
        extra: { formData: { email: formData.email } }
      })
    } finally {
      setLoading(false)
    }
  }, [formData, csrfToken, isOnline, retryAfter, router])

  // ✅ Keyboard navigation
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setError(null)
      setFieldErrors({})
    }
  }, [])

  // ✅ Show loading skeleton while checking session
  if (checkingSession) {
    return (
      <Card className="w-full max-w-md mx-auto">
        <CardHeader className="text-center">
          <CardTitle className="text-3xl font-bold tracking-tight">EduCRM</CardTitle>
          <CardDescription>Yuklanmoqda...</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <div className="h-4 bg-muted rounded animate-pulse" />
            <div className="h-10 bg-muted rounded animate-pulse" />
          </div>
          <div className="space-y-2">
            <div className="h-4 bg-muted rounded animate-pulse" />
            <div className="h-10 bg-muted rounded animate-pulse" />
          </div>
          <div className="h-11 bg-muted rounded animate-pulse" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="w-full max-w-md mx-auto" onKeyDown={handleKeyDown}>
      <CardHeader className="text-center">
        <CardTitle className="text-3xl font-bold tracking-tight">EduCRM</CardTitle>
        <CardDescription>Ta'lim agentligingiz hisobiga kiring</CardDescription>
      </CardHeader>

      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-6">
          {/* ✅ Offline warning */}
          {!isOnline && (
            <div 
              className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 text-yellow-800 dark:text-yellow-200 px-4 py-3 rounded-xl text-sm flex items-center gap-2"
              role="alert"
              aria-live="polite"
            >
              <WifiOff size={16} />
              <span>Internet aloqasi yo'q</span>
            </div>
          )}

          {/* ✅ Success message */}
          {success && (
            <div 
              className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-800 dark:text-green-200 px-4 py-3 rounded-xl text-sm flex items-center gap-2 animate-in fade-in slide-in-from-top-1"
              role="status"
              aria-live="polite"
            >
              <CheckCircle2 size={16} />
              <span>Muvaffaqiyatli kirildi! Yo'naltirilmoqda...</span>
            </div>
          )}

          {/* ✅ Error message with accessibility */}
          {error && (
            <div 
              ref={errorRef}
              tabIndex={-1}
              className="bg-destructive/10 border border-destructive/20 text-destructive px-4 py-3 rounded-xl text-sm animate-in fade-in slide-in-from-top-1"
              role="alert"
              aria-live="assertive"
              aria-atomic="true"
            >
              {error}
            </div>
          )}

          {/* ✅ Retry timer */}
          {retryAfter > 0 && (
            <div 
              className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 text-orange-800 dark:text-orange-200 px-4 py-3 rounded-xl text-sm text-center"
              role="status"
              aria-live="polite"
            >
              Qaytadan urinish uchun <strong>{retryAfter}</strong> soniya kuting
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="email" className="font-semibold ml-1">Email</Label>
            <div className="relative group">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-primary transition-colors" size={18} />
              <Input
                ref={emailInputRef}
                id="email"
                type="email"
                required
                disabled={loading || retryAfter > 0}
                value={formData.email}
                onChange={(e) => setFormData((prev) => ({ ...prev, email: e.target.value }))}
                placeholder="misol@mail.com"
                className={cn(
                  "pl-11 transition-all",
                  fieldErrors.email && "border-destructive ring-destructive/10"
                )}
                aria-label="Email manzili"
                aria-describedby={fieldErrors.email ? "email-error" : undefined}
                aria-invalid={!!fieldErrors.email}
                autoComplete="email"
              />
            </div>
            {fieldErrors.email && (
              <p 
                id="email-error" 
                className="text-xs font-medium text-destructive ml-1"
                role="alert"
              >
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between ml-1">
              <Label htmlFor="password" className="font-semibold">Parol</Label>
            </div>
            <div className="relative group">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-primary transition-colors" size={18} />
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                disabled={loading || retryAfter > 0}
                value={formData.password}
                onChange={(e) => setFormData((prev) => ({ ...prev, password: e.target.value }))}
                placeholder="••••••••"
                className={cn(
                  "pl-11 pr-11 transition-all",
                  fieldErrors.password && "border-destructive ring-destructive/10"
                )}
                aria-label="Parol"
                aria-describedby={fieldErrors.password ? "password-error" : undefined}
                aria-invalid={!!fieldErrors.password}
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                disabled={loading || retryAfter > 0}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1 disabled:opacity-50"
                aria-label={showPassword ? "Parolni yashirish" : "Parolni ko'rsatish"}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {fieldErrors.password && (
              <p 
                id="password-error" 
                className="text-xs font-medium text-destructive ml-1"
                role="alert"
              >
                {fieldErrors.password}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between px-1">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="rememberMe"
                checked={formData.rememberMe}
                disabled={loading || retryAfter > 0}
                onCheckedChange={(checked) => setFormData(prev => ({ ...prev, rememberMe: checked === true }))}
                aria-label="Meni eslab qol"
              />
              <Label 
                htmlFor="rememberMe" 
                className="text-sm font-medium text-muted-foreground cursor-pointer select-none mb-0"
              >
                Meni eslab qol
              </Label>
            </div>
            <Link 
              href="/forgot-password" 
              className="text-sm text-primary hover:underline font-semibold transition-colors"
              tabIndex={loading ? -1 : 0}
            >
              Parolni unutdingizmi?
            </Link>
          </div>

          <Button
            type="submit"
            disabled={loading || retryAfter > 0 || !isOnline || success}
            className="w-full h-11 font-bold rounded-xl shadow-lg shadow-primary/20 transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
            aria-label="Tizimga kirish"
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Kirilmoqda...</span>
              </>
            ) : success ? (
              <>
                <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                <span>Muvaffaqiyatli!</span>
              </>
            ) : retryAfter > 0 ? (
              <span>{retryAfter}s</span>
            ) : (
              'Kirish'
            )}
          </Button>
        </CardContent>
      </form>

      <CardFooter className="flex justify-center border-t py-6">
        <p className="text-muted-foreground text-sm">
          Akkauntingiz yo'qmi? <span className="text-foreground font-semibold">Admin bilan bog'laning</span>
        </p>
      </CardFooter>
    </Card>
  )
}
