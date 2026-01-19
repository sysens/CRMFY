'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Eye, EyeOff, Loader2, Mail, Lock } from 'lucide-react'
import { loginAction } from '@/lib/actions/auth'
import { z } from 'zod'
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
  const [formData, setFormData] = useState({ 
    email: '', 
    password: '', 
    rememberMe: false 
  })
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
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
      return
    }

    try {
      const res = await loginAction(formData)

      if (res?.error) {
        setError(res.error)
        return
      }

      if (res?.success) {
        if (res.isAdmin) {
          router.push('/administrator')
        } else {
          router.push('/dashboard')
        }
        router.refresh()
      }
    } catch {
      setError("Tizimga kirishda xatolik yuz berdi. Iltimos, qaytadan urinib ko'ring.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card className="w-full max-w-md mx-auto">
      <CardHeader className="text-center">
          <CardTitle className="text-3xl font-bold tracking-tight">EduCRM</CardTitle>
          <CardDescription>Ta'lim agentligingiz hisobiga kiring</CardDescription>
        </CardHeader>

      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-6">
          {error && (
            <div className="bg-destructive/10 border border-destructive/20 text-destructive px-4 py-3 rounded-xl text-sm animate-in fade-in slide-in-from-top-1">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="email" className="font-semibold ml-1">Email</Label>
            <div className="relative group">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-primary transition-colors" size={18} />
              <Input
                id="email"
                type="email"
                required
                value={formData.email}
                onChange={(e) => setFormData((prev) => ({ ...prev, email: e.target.value }))}
                placeholder="misol@mail.com"
                className={cn(
                  "pl-11 transition-all",
                  fieldErrors.email && "border-destructive ring-destructive/10"
                )}
              />
            </div>
            {fieldErrors.email && <p className="text-xs font-medium text-destructive ml-1">{fieldErrors.email}</p>}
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
                value={formData.password}
                onChange={(e) => setFormData((prev) => ({ ...prev, password: e.target.value }))}
                placeholder="••••••••"
                className={cn(
                  "pl-11 pr-11 transition-all",
                  fieldErrors.password && "border-destructive ring-destructive/10"
                )}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {fieldErrors.password && <p className="text-xs font-medium text-destructive ml-1">{fieldErrors.password}</p>}
          </div>

          <div className="flex items-center justify-between px-1">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="rememberMe"
                checked={formData.rememberMe}
                onCheckedChange={(checked) => setFormData(prev => ({ ...prev, rememberMe: checked === true }))}
              />
              <Label htmlFor="rememberMe" className="text-sm font-medium text-muted-foreground cursor-pointer select-none mb-0">
                Meni eslab qol
              </Label>
            </div>
            <Link 
              href="/forgot-password" 
              className="text-sm text-primary hover:underline font-semibold transition-colors"
            >
              Parolni unutdingizmi?
            </Link>
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full h-11 font-bold rounded-xl shadow-lg shadow-primary/20 transition-all active:scale-[0.98]"
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Kirilmoqda...
              </>
            ) : 'Kirish'}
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
