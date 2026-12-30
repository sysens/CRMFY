'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { fetchAnalyticsJson, formatAnalyticsMoney } from '@/components/analytics/analytics-client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/client/api'

interface MarketingSpend {
  id: string
  utmSource: string
  amountCents: number
  currency: string
  periodStart: string
  periodEnd: string
}

const SPEND_URL = '/api/marketing-spend'
/** GET /api/marketing-spend qaytaradigan yozuvlar chegarasi */
const SPEND_LIST_LIMIT = 50

const fetchSpends = (url: string) => fetchAnalyticsJson<{ spends: MarketingSpend[] }>(url)
const fetchSources = (url: string) => fetchAnalyticsJson<{ sources: { id: string; name: string }[] }>(url)

function toDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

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
  const { data, error, isLoading, mutate } = useSWR(SPEND_URL, fetchSpends, { revalidateOnFocus: false })
  const { data: sourceData } = useSWR('/api/lead-sources?active=true', fetchSources, { revalidateOnFocus: false })
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const spends = data?.spends ?? []

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      await api.request(SPEND_URL, {
        method: 'POST',
        body: JSON.stringify({
          utmSource: form.source,
          amountCents: Math.round(Number(form.amount) * 100),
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
      message: `${spend.utmSource}: ${formatAnalyticsMoney(spend.amountCents / 100, spend.currency)} xarajatini o'chirmoqchimisiz?`,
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
        <CardTitle>Marketing xarajatlari</CardTitle>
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
              type="number"
              inputMode="decimal"
              min={0.01}
              max={10_000_000_000}
              step="any"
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
          <p role="alert" className="text-sm text-destructive">
            {error instanceof Error ? error.message : "Xarajatlarni yuklab bo'lmadi"}
          </p>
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
                    {spend.periodStart.slice(0, 10)} — {spend.periodEnd.slice(0, 10)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-semibold tabular-nums">
                    {formatAnalyticsMoney(spend.amountCents / 100, spend.currency)}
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
