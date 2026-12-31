'use client'

import { useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Loader2 } from 'lucide-react'
import { IndustryPresetPicker } from '@/components/onboarding/IndustryPresetPicker'
import { TimeZoneSelect } from '@/components/onboarding/TimeZoneSelect'
import {
  CURRENCY_OPTIONS,
  DEFAULT_TIME_ZONE,
  detectBrowserTimeZone,
  suggestCurrencyForTimeZone,
} from '@/components/onboarding/localization-options'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import {
  DEFAULT_INDUSTRY,
  isSupportedCurrency,
  type SupportedCurrency,
} from '@/lib/shared/workspace-modules'

const subscribeNoop = () => () => {}

interface RegisterFormData {
  email: string
  password: string
  name: string
  workspaceName: string
}

interface RegisterError {
  error: string
  issues?: { fieldErrors?: Record<string, string[]> }
}

export default function RegisterPage() {
  const router = useRouter()
  const [formData, setFormData] = useState<RegisterFormData>({
    email: '',
    password: '',
    name: '',
    workspaceName: '',
  })
  const [industry, setIndustry] = useState<string>(DEFAULT_INDUSTRY)
  // Brauzer timezone'i faqat client'da aniqlanadi (SSR'da null) — hydration mos kelishi uchun
  const detectedTimeZone = useSyncExternalStore(subscribeNoop, detectBrowserTimeZone, () => null)
  const [timeZoneOverride, setTimeZoneOverride] = useState<string | null>(null)
  const [currencyOverride, setCurrencyOverride] = useState<SupportedCurrency | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const timezone = timeZoneOverride ?? detectedTimeZone ?? DEFAULT_TIME_ZONE
  const defaultCurrency = currencyOverride ?? suggestCurrencyForTimeZone(timezone)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const res = await fetchWithCsrf('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, industry, timezone, defaultCurrency }),
      })

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as RegisterError | null
        setError(data?.error || "Ro'yxatdan o'tib bo'lmadi. Qayta urinib ko'ring.")
        return
      }

      router.replace('/dashboard')
      router.refresh()
    } catch {
      setError("Tarmoq xatosi yuz berdi. Qayta urinib ko'ring.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card className="w-full max-w-md mx-auto">
      <CardHeader className="text-center">
          <CardTitle className="text-3xl font-bold tracking-tight">CRMFY</CardTitle>
          <CardDescription>Kompaniyangiz uchun CRM tizimini ishga tushiring</CardDescription>
        </CardHeader>

      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="name">Ismingiz</Label>
            <Input
              id="name"
              type="text"
              value={formData.name}
              onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Isfandiyor"
              maxLength={120}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              value={formData.email}
              onChange={(e) => setFormData((prev) => ({ ...prev, email: e.target.value }))}
              placeholder="misol@mail.com"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Parol</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              aria-describedby="password-rules"
              value={formData.password}
              onChange={(e) => setFormData((prev) => ({ ...prev, password: e.target.value }))}
              placeholder="••••••••"
            />
            <p id="password-rules" className="text-xs text-neutral-500 dark:text-neutral-400">
              Kamida 12 ta belgi, katta-kichik harf, raqam va maxsus belgi bo&apos;lishi kerak.
            </p>
          </div>

          <div className="space-y-2">
              <Label htmlFor="workspaceName">Kompaniya nomi</Label>
              <Input
                id="workspaceName"
                type="text"
                value={formData.workspaceName}
                onChange={(e) => setFormData((prev) => ({ ...prev, workspaceName: e.target.value }))}
                placeholder="Masalan: Alfa Savdo"
                maxLength={120}
                required
              />
            </div>

          <div className="space-y-2">
            <Label>Soha</Label>
            <IndustryPresetPicker value={industry} onChange={setIndustry} disabled={loading} showModules={false} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="register-timezone">Vaqt mintaqasi</Label>
            <TimeZoneSelect
              id="register-timezone"
              value={timezone}
              onChange={setTimeZoneOverride}
              disabled={loading}
            />
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Brauzeringiz bo&apos;yicha avtomatik aniqlandi.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="register-currency">Asosiy valyuta</Label>
            <Select
              value={defaultCurrency}
              onValueChange={(value) => {
                if (isSupportedCurrency(value)) setCurrencyOverride(value)
              }}
              disabled={loading}
            >
              <SelectTrigger id="register-currency" className="w-full">
                <SelectValue placeholder="Valyuta tanlang" />
              </SelectTrigger>
              <SelectContent>
                {CURRENCY_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {error && (
            <div role="alert" className="bg-destructive/10 border border-destructive/20 text-destructive px-4 py-3 rounded-xl text-sm animate-in fade-in slide-in-from-top-1">
              {error}
            </div>
          )}

          <Button
            type="submit"
            disabled={loading}
            className="w-full h-11 font-bold"
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Hisob ochilmoqda...
              </>
            ) : "Hisob ochish"}
          </Button>
        </CardContent>
      </form>

      <CardFooter className="flex justify-center border-t py-6">
        <p className="text-neutral-500 dark:text-neutral-400 text-sm">
          Akkauntingiz bormi?{' '}
          <Link href="/login" className="text-primary hover:underline font-semibold">
            Kirish
          </Link>
        </p>
      </CardFooter>
    </Card>
  )
}
