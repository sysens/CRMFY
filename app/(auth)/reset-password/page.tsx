'use client'

import { FormEvent, Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2 } from 'lucide-react'

import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const TOKEN_REGEX = /^[a-f0-9]{64}$/i

type ResetResponse = {
  ok?: boolean
  error?: string
  message?: string
  redirectTo?: string
}

type SubmissionState = 'idle' | 'submitting' | 'success'

function ResetPasswordForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams?.get('token') || ''

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submissionState, setSubmissionState] = useState<SubmissionState>('idle')
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [redirectTarget, setRedirectTarget] = useState('/login?reset=success')

  const tokenIsValid = TOKEN_REGEX.test(token)
  const loading = submissionState === 'submitting'
  const isSuccess = submissionState === 'success'
  const isFormLocked = loading || isSuccess

  useEffect(() => {
    if (!isSuccess) return

    const softRedirectTimer = window.setTimeout(() => {
      router.replace(redirectTarget)
    }, 250)

    const hardRedirectTimer = window.setTimeout(() => {
      window.location.replace(redirectTarget)
    }, 1800)

    return () => {
      window.clearTimeout(softRedirectTimer)
      window.clearTimeout(hardRedirectTimer)
    }
  }, [isSuccess, redirectTarget, router])

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isFormLocked) return

    setErrorMessage('')
    setSuccessMessage('')

    if (!tokenIsValid) {
      setErrorMessage('Havola yaroqsiz yoki muddati tugagan.')
      return
    }

    if (password !== confirmPassword) {
      setErrorMessage('Parollar bir xil emas.')
      return
    }

    setSubmissionState('submitting')
    let resetSucceeded = false

    try {
      const response = await fetchWithCsrf('/api/auth/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })

      const data = (await response.json().catch(() => ({}))) as ResetResponse
      if (!response.ok) {
        setErrorMessage(data.error || 'Parolni yangilashda xatolik yuz berdi.')
        return
      }

      if (data.ok === false) {
        setErrorMessage(data.error || 'Parolni yangilashda xatolik yuz berdi.')
        return
      }

      const nextRedirectTarget =
        typeof data.redirectTo === 'string' && data.redirectTo.startsWith('/')
          ? data.redirectTo
          : '/login?reset=success'

      setRedirectTarget(nextRedirectTarget)
      setSuccessMessage(data.message || "Parol muvaffaqiyatli yangilandi. Kirish sahifasiga yo'naltirilmoqda...")
      setPassword('')
      setConfirmPassword('')
      setSubmissionState('success')
      resetSucceeded = true
    } catch {
      setErrorMessage("Tarmoq xatosi yuz berdi. Qayta urinib ko'ring.")
    } finally {
      if (!resetSucceeded) {
        setSubmissionState('idle')
      }
    }
  }

  if (!tokenIsValid) {
    return (
      <Card className="w-full max-w-md border-destructive/40">
        <CardHeader>
          <CardTitle>Havola yaroqsiz</CardTitle>
          <CardDescription>
            Parol tiklash havolasi noto&#39;g&#39;ri yoki muddati tugagan.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Link href="/forgot-password" className="text-sm text-primary hover:underline">
            Yangi havola so&#39;rash
          </Link>
        </CardFooter>
      </Card>
    )
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Yangi parol o&#39;rnating</CardTitle>
        <CardDescription>
          Kamida 12 ta belgi, katta-kichik harf, raqam va maxsus belgi bo&#39;lishi kerak.
        </CardDescription>
      </CardHeader>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="password">Yangi parol</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={12}
              maxLength={128}
              required
              disabled={isFormLocked}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Parolni tasdiqlang</Label>
            <Input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              minLength={12}
              maxLength={128}
              required
              disabled={isFormLocked}
            />
          </div>

          {errorMessage ? (
            <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {errorMessage}
            </div>
          ) : null}

          {successMessage ? (
            <div className="rounded-md border border-emerald-300/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
              {successMessage}
            </div>
          ) : null}
        </CardContent>

        <CardFooter className="flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={isFormLocked}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saqlanmoqda...
              </>
            ) : isSuccess ? (
              "Yo'naltirilmoqda..."
            ) : (
              'Parolni yangilash'
            )}
          </Button>

          {isSuccess ? (
            <Link href={redirectTarget} className="text-sm text-primary hover:underline">
              Agar yo&#39;naltirilmasa, qo&#39;lda kirish sahifasiga o&#39;ting
            </Link>
          ) : (
            <Link href="/forgot-password" className="text-sm text-primary hover:underline">
              Yangi havola so&#39;rash
            </Link>
          )}

          <Link href="/login" className="text-sm text-neutral-500 dark:text-neutral-400 hover:underline">
            Kirish sahifasiga qaytish
          </Link>
        </CardFooter>
      </form>
    </Card>
  )
}

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Suspense fallback={<Card className="w-full max-w-md"><CardHeader><CardTitle>Yuklanmoqda...</CardTitle></CardHeader></Card>}>
        <ResetPasswordForm />
      </Suspense>
    </div>
  )
}
