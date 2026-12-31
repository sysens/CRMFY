'use client'

import { useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Loader2 } from "lucide-react"
import { clearCsrfToken } from "@/lib/client/api"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import {
  DEFAULT_INDUSTRY,
  isSupportedCurrency,
  type SupportedCurrency,
} from "@/lib/shared/workspace-modules"
import { IndustryPresetPicker } from "@/components/onboarding/IndustryPresetPicker"
import { TimeZoneSelect } from "@/components/onboarding/TimeZoneSelect"
import {
  CURRENCY_OPTIONS,
  DEFAULT_TIME_ZONE,
  detectBrowserTimeZone,
  suggestCurrencyForTimeZone,
} from "@/components/onboarding/localization-options"

const subscribeNoop = () => () => {}

export default function WorkspaceForm() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [industry, setIndustry] = useState<string>(DEFAULT_INDUSTRY)
  // Brauzer timezone'i faqat client'da aniqlanadi (SSR'da null) — hydration mos kelishi uchun
  const detectedTimeZone = useSyncExternalStore(subscribeNoop, detectBrowserTimeZone, () => null)
  const [timeZoneOverride, setTimeZoneOverride] = useState<string | null>(null)
  const [currencyOverride, setCurrencyOverride] = useState<SupportedCurrency | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const timezone = timeZoneOverride ?? detectedTimeZone ?? DEFAULT_TIME_ZONE
  // Valyuta foydalanuvchi o'zgartirmaguncha timezone'ga qarab taklif qilinadi
  const defaultCurrency = currencyOverride ?? suggestCurrencyForTimeZone(timezone)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')

    try {
      const res = await fetchWithCsrf('/api/onboarding/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, industry, timezone, defaultCurrency })
      })

      const data = await res.json()
      // 409: ish maydoni allaqachon ochilgan (masalan, boshqa oynada)
      if (!res.ok && res.status !== 409) throw new Error(data.error || 'Xatolik yuz berdi')

      router.push('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xatolik yuz berdi')
    } finally {
      setLoading(false)
    }
  }

  // Bu sahifada menyu yo'q: boshqa hisob bilan kirmoqchi bo'lgan foydalanuvchi shu yerdan chiqadi
  const handleLogout = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetchWithCsrf('/api/auth/logout', { method: 'POST', cache: 'no-store' })
      if (!res.ok) throw new Error()
      clearCsrfToken()
      window.location.replace('/login')
    } catch {
      setError('Chiqishda xatolik yuz berdi')
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950 flex items-center justify-center p-4">
      <Card className="w-full max-w-2xl">
        <CardHeader className="text-center">
          <div className="bg-primary/10 text-primary w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl">
            🏢
          </div>
          <CardTitle>Workspace yaratish</CardTitle>
          <CardDescription>
            Kompaniya nomini kiriting va sohangizni tanlang — voronka va modullar shunga qarab tayyorlanadi.
            Bu sozlamalarni keyinroq ham o&apos;zgartirish mumkin.
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="name">Kompaniya nomi (Workspace)</Label>
              <Input
                id="name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Masalan: Alfa Savdo"
              />
            </div>

            <div className="space-y-2">
              <Label>Soha</Label>
              <IndustryPresetPicker value={industry} onChange={setIndustry} disabled={loading} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="onboarding-timezone">Vaqt mintaqasi</Label>
                <TimeZoneSelect
                  id="onboarding-timezone"
                  value={timezone}
                  onChange={setTimeZoneOverride}
                  disabled={loading}
                />
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Brauzeringiz bo&apos;yicha avtomatik aniqlandi.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="onboarding-currency">Asosiy valyuta</Label>
                <Select
                  value={defaultCurrency}
                  onValueChange={(value) => {
                    if (isSupportedCurrency(value)) setCurrencyOverride(value)
                  }}
                  disabled={loading}
                >
                  <SelectTrigger id="onboarding-currency" className="w-full">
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
            </div>

            {error && (
              <div role="alert" className="bg-destructive/10 text-destructive p-3 rounded-lg text-sm font-medium border border-destructive/20">
                {error}
              </div>
            )}

            <Button
              type="submit"
              className="w-full"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Yaratilmoqda...
                </>
              ) : (
                'Ishni boshlash'
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              disabled={loading}
              onClick={() => void handleLogout()}
            >
              Boshqa hisob bilan kirish
            </Button>
          </CardContent>
        </form>
      </Card>
    </div>
  )
}
