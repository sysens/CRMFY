'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Loader2 } from "lucide-react"
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'

interface SetupPasswordClientProps {
  token: string
}

type SetupPasswordResponse = {
  error?: string
  requiresWorkspace?: boolean
}

function InviteHelp() {
  return (
    <div className="space-y-2 text-center text-sm text-neutral-500 dark:text-neutral-400">
      <p>
        Havola muddati o&apos;tgan yoki ishlatilgan bo&apos;lsa, administratordan yangi taklif yuborishni so&apos;rang.
      </p>
      <p className="flex justify-center gap-4">
        <Link href="/login" className="text-primary hover:underline">Kirish</Link>
        <Link href="/forgot-password" className="text-primary hover:underline">Parolni tiklash</Link>
      </p>
    </div>
  )
}

export function SetupPasswordClient({ token }: SetupPasswordClientProps) {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (password !== confirmPassword) {
      setError('Parollar mos kelmadi')
      return
    }

    setLoading(true)
    setError('')

    try {
      const response = await fetchWithCsrf('/api/auth/setup-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })

      const data = await response.json() as SetupPasswordResponse
      if (!response.ok) {
        throw new Error(data.error || 'Xatolik yuz berdi')
      }

      const nextUrl = data.requiresWorkspace ? '/onboarding/workspace' : '/dashboard'
      router.replace(nextUrl)
      router.refresh()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Xatolik yuz berdi')
    } finally {
      setLoading(false)
    }
  }

  if (!token) {
    return (
      <Card className="w-full max-w-md border-destructive">
        <CardHeader>
          <CardTitle className="text-destructive">Xatolik</CardTitle>
          <CardDescription>
            Kirish uchun havola noto'g'ri yoki yo'q.
          </CardDescription>
        </CardHeader>
        <CardFooter className="justify-center">
          <InviteHelp />
        </CardFooter>
      </Card>
    )
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Parolni sozlash</CardTitle>
        <CardDescription>
          Hisobingizni faollashtirish uchun yangi parol tanlang
        </CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-4">
          <input type="hidden" name="token" value={token} />
          <div className="space-y-2">
            <Label htmlFor="password">Yangi parol</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              aria-describedby="password-rules"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
            />
            <p id="password-rules" className="text-xs text-neutral-500 dark:text-neutral-400">
              Kamida 12 ta belgi, katta-kichik harf, raqam va maxsus belgi bo&apos;lishi kerak.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Parolni tasdiqlang</Label>
            <Input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              maxLength={128}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="••••••••"
            />
          </div>

          {error ? (
            <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm font-medium text-destructive">
              {error}
            </div>
          ) : null}
        </CardContent>
        <CardFooter className="flex-col gap-4 pt-6">
          <Button
            type="submit"
            className="w-full"
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saqlanmoqda...
              </>
            ) : (
              'Parolni saqlash'
            )}
          </Button>
          <InviteHelp />
        </CardFooter>
      </form>
    </Card>
  )
}
