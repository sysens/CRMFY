'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { fetchAnalyticsJson } from '@/components/analytics/analytics-client'
import { LoadError } from '@/components/analytics/LoadError'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/client/api'
import { formatCurrencyValue, parseMoneyInputToCents } from '@/lib/currency'
import { formatUzDate } from '@/lib/shared/uz-date'

interface MarketingSpend {
  id: string
  utmSource: string
  amountCents: number
  currency: string
  periodStart: string
  periodEnd: string
}

export const SPEND_URL = '/api/marketing-spend'
/** GET /api/marketing-spend qaytaradigan yozuvlar chegarasi */
const SPEND_LIST_LIMIT = 50
const MAX_AMOUNT_CENTS = 1_000_000_000_000

const fetchSpends = (url: string) => fetchAnalyticsJson<{ spends: MarketingSpend[] }>(url)
const fetchSources = (url: string) => fetchAnalyticsJson<{ sources: { id: string; name: string }[] }>(url)

function toDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

/** Tiyin/sent bo'lsa yaxlitlanmaydi: ro'yxatda aynan kiritilgan summa turadi */
function formatSpendAmount({ amountCents, currency }: MarketingSpend): string {
  const fractionDigits = amountCents % 100 === 0 ? 0 : 2
  return formatCurrencyValue(amountCents / 100, currency, {
    locale: 'en-US',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })
}

/** Davr chegaralari UTC'da saqlanadi: mahalliy vaqtda tugash sanasi bir kunga surilib ketardi */
const formatSpendDate = (value: string) => formatUzDate(value, { year: true, timeZone: 'UTC' })

function emptyForm() {
  const now = new Date()
  return {
    source: '',
    amount: '',
    start: toDateKey(new Date(now.getFullYear(), now.getMonth(), 1)),
    end: toDateKey(now),
  }
}

interface MarketingSpendCardProps {
  /** Workspace asosiy valyutasi: ROI faqat shu valyutadagi xarajatni hisoblaydi. */
  currency: string
  /** Xarajat o'zgargach ROI ko'rsatkichlarini qayta yuklash uchun. */
  onChanged: () => Promise<void>
}

export function MarketingSpendCard({ currency, onChanged }: MarketingSpendCardProps) {
  const { confirmAsync } = useConfirmDialog()
  const { data, error, isLoading, isValidating, mutate } = useSWR(SPEND_URL, fetchSpends, { revalidateOnFocus: false })
  const { data: sourceData } = useSWR('/api/lead-sources?active=true', fetchSources, { revalidateOnFocus: false })
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const spends = data?.spends ?? []

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const amountCents = parseMoneyInputToCents(form.amount)
    if (!amountCents || amountCents > MAX_AMOUNT_CENTS) {
      toast.error("Summa 0 dan katta va 10 milliarddan oshmasligi kerak, masalan: 1500000 yoki 1500,50")
      return
    }
    setSaving(true)
    try {
      await api.request(SPEND_URL, {
        method: 'POST',
        body: JSON.stringify({
          utmSource: form.source,
          amountCents,
          periodStart: `${form.start}T00:00:00.000Z`,
          periodEnd: `${form.end}T23:59:59.999Z`,
        }),
      })
      toast.success('Xarajat saqlandi')
      setForm(emptyForm())
      await Promise.all([mutate(), onChanged()])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Xarajatni saqlab bo'lmadi")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (spend: MarketingSpend) => {
    const confirmed = await confirmAsync({
      title: "Xarajatni o'chirish",
      message: `${spend.utmSource}: ${formatSpendAmount(spend)} xarajatini o'chirmoqchimisiz?`,
      confirmLabel: "O'chirish",
      cancelLabel: 'Bekor qilish',
      variant: 'destructive',
    })
    if (!confirmed) return

    try {
      await api.request(`${SPEND_URL}?id=${encodeURIComponent(spend.id)}`, { method: 'DELETE' })
      toast.success("Xarajat o'chirildi")
      await Promise.all([mutate(), onChanged()])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Xarajatni o'chirib bo'lmadi")
    }
  }

  return (
    <Card className="rounded-2xl border-border/70 shadow-sm">
      <CardHeader>
        <CardTitle><h2>Marketing xarajatlari</h2></CardTitle>
        <CardDescription>
          ROI, ROAS va CAC davri so&apos;nggi 12 oyga to&apos;g&apos;ri keladigan xarajatlar bo&apos;yicha hisoblanadi. Manba lid
          manbasi nomi yoki utm_source qiymati bilan bir xil yozilsa, xarajat o&apos;sha manba daromadi bilan
          solishtiriladi.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <div className="space-y-1">
            <Label htmlFor="marketing-spend-source">Manba</Label>
            <Input
              id="marketing-spend-source"
              list="marketing-spend-sources"
              required
              maxLength={255}
              placeholder="Instagram"
              value={form.source}
              onChange={(event) => setForm((prev) => ({ ...prev, source: event.target.value }))}
            />
            <datalist id="marketing-spend-sources">
              {(sourceData?.sources ?? []).map((source) => (
                <option key={source.id} value={source.name} />
              ))}
            </datalist>
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketing-spend-amount">Summa ({currency})</Label>
            <Input
              id="marketing-spend-amount"
              // type="number" emas: brauzer vergulni indamay tashlab, 1000,50 ni 100050 qilib yuboradi
              type="text"
              inputMode="decimal"
              required
              value={form.amount}
              onChange={(event) => setForm((prev) => ({ ...prev, amount: event.target.value }))}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketing-spend-start">Boshlanish sanasi</Label>
            <Input
              id="marketing-spend-start"
              type="date"
              required
              min="2000-01-01"
              max={form.end}
              value={form.start}
              onChange={(event) => setForm((prev) => ({ ...prev, start: event.target.value }))}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="marketing-spend-end">Tugash sanasi</Label>
            <Input
              id="marketing-spend-end"
              type="date"
              required
              min={form.start}
              max="2100-12-31"
              value={form.end}
              onChange={(event) => setForm((prev) => ({ ...prev, end: event.target.value }))}
            />
          </div>
          <div className="flex items-end">
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              <span className="ml-1.5">Qo&apos;shish</span>
            </Button>
          </div>
        </form>

        {isLoading ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-neutral-500" />
        ) : error && !data ? (
          <LoadError
            message={error instanceof Error ? error.message : "Xarajatlarni yuklab bo'lmadi"}
            onRetry={() => void mutate()}
            isRetrying={isValidating}
            className="text-destructive dark:text-destructive"
          />
        ) : spends.length === 0 ? (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">Hali marketing xarajati kiritilmagan.</p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {spends.map((spend) => (
              <li
                key={spend.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-4 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{spend.utmSource}</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {formatSpendDate(spend.periodStart)} — {formatSpendDate(spend.periodEnd)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-semibold tabular-nums">
                    {formatSpendAmount(spend)}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`${spend.utmSource} xarajatini o'chirish`}
                    onClick={() => void handleDelete(spend)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {spends.length >= SPEND_LIST_LIMIT ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Oxirgi kiritilgan {SPEND_LIST_LIMIT} ta xarajat ko&apos;rsatilgan.
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
