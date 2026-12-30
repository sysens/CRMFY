'use client'

import { FormEvent, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'

import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_EMAIL_LENGTH = 254
const COOLDOWN_SECONDS = 60

type ForgotPasswordResponse = {
  ok?: boolean
  error?: string
  message?: string
  resetLink?: string
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

function isValidEmail(value: string): boolean {
  return value.length > 0 && value.length <= MAX_EMAIL_LENGTH && EMAIL_REGEX.test(value)
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [successMessage, setSuccessMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [debugResetLink, setDebugResetLink] = useState<string | null>(null)

  useEffect(() => {
    if (cooldown <= 0) return

    const timer = setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1))
    }, 1000)

    return () => clearInterval(timer)
  }, [cooldown])

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (loading || cooldown > 0) return

    setErrorMessage('')
    setSuccessMessage('')
    setDebugResetLink(null)

    const normalizedEmail = normalizeEmail(email)
    if (!isValidEmail(normalizedEmail)) {
      setErrorMessage("Email formatini to'g'ri kiriting.")
      return
    }

    setLoading(true)
    try {
      const response = await fetchWithCsrf('/api/auth/forgot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail }),
      })

      const data = (await response.json().catch(() => ({}))) as ForgotPasswordResponse

      if (!response.ok) {
        if (response.status === 429) {
          setErrorMessage(data.error || "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring.")
        } else {
          setErrorMessage("So'rovni yuborishda xatolik yuz berdi. Iltimos, qayta urinib ko'ring.")
        }
        return
      }

      setSuccessMessage(
        data.message || "Agar email tizimda mavjud bo'lsa, parolni tiklash bo'yicha ko'rsatma yuborildi."
      )
      setCooldown(COOLDOWN_SECONDS)

      if (typeof data.resetLink === 'string' && data.resetLink.length > 0) {
        setDebugResetLink(data.resetLink)
      }
    } catch {
      setErrorMessage("Tarmoq xatosi yuz berdi. Qayta urinib ko'ring.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-2">
          <CardTitle>Parolni tiklash</CardTitle>
          <CardDescription>
            Email manzilingizni kiriting. Tizim xavfsizlik sababli javobni har doim bir xil formatda qaytaradi.
          </CardDescription>
        </CardHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                maxLength={MAX_EMAIL_LENGTH}
                disabled={loading || cooldown > 0}
                required
              />
            </div>

            {errorMessage ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {errorMessage}
              </div>
            ) : null}

            {successMessage ? (
              <div className="rounded-md border border-emerald-300/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
                {successMessage}
              </div>
            ) : null}

            {debugResetLink ? (
              <div className="rounded-md border border-amber-300/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                Dev rejimida test uchun havola:{" "}
                <a href={debugResetLink} className="underline break-all">
                  {debugResetLink}
                </a>
              </div>
            ) : null}
          </CardContent>

          <CardFooter className="flex flex-col gap-3">
            <Button
              type="submit"
              className="w-full"
              disabled={loading || cooldown > 0}
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Yuborilmoqda...
                </>
              ) : cooldown > 0 ? (
                `${cooldown}s dan keyin qayta yuborish`
              ) : (
                "Tiklash havolasini yuborish"
              )}
            </Button>

            <Link href="/login" className="text-sm text-neutral-500 dark:text-neutral-400 hover:underline">
              Kirish sahifasiga qaytish
            </Link>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}
