"use client"

import { useState, type FormEvent } from "react"
import useSWR from "swr"
import { Loader2, Pencil, Save, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { formatMoneyFromCents, useDashboardCurrency } from "@/components/dashboard/dashboard-currency"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { fetchWithNetworkError } from "@/lib/client/error-handling"
import { parseMoneyInputToCents } from "@/lib/currency"
import { useUnsavedChanges } from "./unsaved-changes"

const SALES_TARGET_URL = "/api/settings/sales-target"
const COMPANY = "company"
const MAX_TARGET_CENTS = 1_000_000_000_000

const PERIODS = [
  { value: "monthly", label: "Oylik", months: 1 },
  { value: "quarterly", label: "Choraklik", months: 3 },
  { value: "yearly", label: "Yillik", months: 12 },
  { value: "custom", label: "Boshqa davr", months: 0 },
]

interface SalesTarget {
  id: string
  userId: string | null
  period: string
  targetCents: number
  targetAmount: number
  startDate: string
  endDate: string
}

interface SalesTargetResponse {
  targets: SalesTarget[]
  members: { userId: string; name: string }[]
}

async function loadTargets(url: string): Promise<SalesTargetResponse> {
  const res = await fetchWithNetworkError(url, { credentials: "include" })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || "Yuklashda xatolik")
  return body
}

/** Oy, chorak va yil doim to'liq davr: tanlangan sana tushgan davrning birinchi va oxirgi kuni. */
export function fitToPeriod(period: string, startDate: string, endDate: string) {
  const months = PERIODS.find((item) => item.value === period)?.months
  // Yil klaviaturada terilayotganda "0002", "0020" kabi oraliq qiymatlar keladi — ularga tegilmaydi
  if (!months || startDate < "1000") return { startDate, endDate }

  const [year, month] = startDate.split("-").map(Number)
  const firstMonth = Math.floor((month - 1) / months) * months
  const toKey = (date: Date) => date.toISOString().slice(0, 10)
  return {
    startDate: toKey(new Date(Date.UTC(year, firstMonth, 1))),
    endDate: toKey(new Date(Date.UTC(year, firstMonth + months, 0))),
  }
}

interface TargetForm {
  /** Tahrirlanayotgan reja; yangi reja uchun bo'sh */
  id?: string
  owner: string
  period: string
  startDate: string
  endDate: string
  amount: string
}

function emptyForm(): TargetForm {
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`
  return { owner: COMPANY, period: "monthly", ...fitToPeriod("monthly", today, today), amount: "" }
}

const toForm = (target: SalesTarget): TargetForm => ({
  id: target.id,
  owner: target.userId ?? COMPANY,
  period: target.period,
  startDate: target.startDate,
  endDate: target.endDate,
  amount: String(target.targetAmount),
})

const SalesTargetSettings = () => {
  const currency = useDashboardCurrency()
  const { confirmAsync } = useConfirmDialog()
  const { data, error, isLoading, mutate } = useSWR(SALES_TARGET_URL, loadTargets, { revalidateOnFocus: false })
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const members = data?.members ?? []
  const targets = data?.targets ?? []
  const editedTarget = targets.find((target) => target.id === form.id)
  useUnsavedChanges(JSON.stringify(form) !== JSON.stringify(editedTarget ? toForm(editedTarget) : emptyForm()))
  const ownerName = (userId: string | null) =>
    userId ? members.find((member) => member.userId === userId)?.name ?? "Sobiq xodim" : "Butun kompaniya"

  const updatePeriod = (patch: { period?: string; startDate?: string; endDate?: string }) =>
    setForm((prev) => {
      const next = { ...prev, ...patch }
      return { ...next, ...fitToPeriod(next.period, next.startDate, next.endDate) }
    })

  const send = async (url: string, init: RequestInit) => {
    const res = await fetchWithCsrf(url, init)
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error || "Saqlashda xatolik")
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const targetCents = parseMoneyInputToCents(form.amount)
    if (!targetCents || targetCents > MAX_TARGET_CENTS) {
      toast.error("Reja summasi 0 dan katta va 10 milliarddan oshmasligi kerak, masalan: 1500000 yoki 1500,50")
      return
    }
    setSaving(true)
    try {
      await send(SALES_TARGET_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: form.id,
          userId: form.owner === COMPANY ? null : form.owner,
          period: form.period,
          startDate: form.startDate,
          endDate: form.endDate,
          targetAmount: targetCents / 100,
        }),
      })
      toast.success("Savdo rejasi saqlandi")
      setForm(emptyForm())
      await mutate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Saqlashda xatolik")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (target: SalesTarget) => {
    const confirmed = await confirmAsync({
      title: "Rejani o'chirish",
      message: `${ownerName(target.userId)}: ${target.startDate} — ${target.endDate} rejasini o'chirishni xohlaysizmi?`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    try {
      await send(`${SALES_TARGET_URL}?id=${encodeURIComponent(target.id)}`, { method: "DELETE" })
      toast.success("Savdo rejasi o'chirildi")
      setForm((prev) => (prev.id === target.id ? emptyForm() : prev))
      await mutate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "O'chirishda xatolik")
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Savdo rejasi</CardTitle>
        <CardDescription>
          Ish stolidagi &quot;Savdo rejasi&quot; vidjeti shu yerdagi summa bilan solishtiriladi. Summa asosiy valyutada ({currency}) kiritiladi.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="sales-target-owner">Kim uchun</Label>
            <Select value={form.owner} onValueChange={(owner) => setForm((prev) => ({ ...prev, owner }))}>
              <SelectTrigger id="sales-target-owner" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={COMPANY}>Butun kompaniya</SelectItem>
                {members.map((member) => (
                  <SelectItem key={member.userId} value={member.userId}>
                    {member.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="sales-target-period">Davr</Label>
            <Select value={form.period} onValueChange={(period) => updatePeriod({ period })}>
              <SelectTrigger id="sales-target-period" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIODS.map((period) => (
                  <SelectItem key={period.value} value={period.value}>
                    {period.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="sales-target-amount">Reja summasi ({currency})</Label>
            <Input
              id="sales-target-amount"
              // type="number" emas: brauzer vergulni indamay tashlab, 1000,50 ni 100050 qilib yuboradi
              type="text"
              inputMode="decimal"
              required
              value={form.amount}
              onChange={(event) => setForm((prev) => ({ ...prev, amount: event.target.value }))}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sales-target-start">Boshlanish sanasi</Label>
            <Input
              id="sales-target-start"
              type="date"
              required
              min="2000-01-01"
              value={form.startDate}
              onChange={(event) => updatePeriod({ startDate: event.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sales-target-end">Tugash sanasi</Label>
            <Input
              id="sales-target-end"
              type="date"
              required
              min={form.startDate}
              disabled={form.period !== "custom"}
              value={form.endDate}
              onChange={(event) => updatePeriod({ endDate: event.target.value })}
            />
          </div>
          <div className="flex items-end gap-2">
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span className="ml-1.5">Saqlash</span>
            </Button>
            {form.id ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setForm(emptyForm())}>
                Bekor qilish
              </Button>
            ) : null}
          </div>
        </form>

        {isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-neutral-500" />
          </div>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : "Yuklashda xatolik"}</p>
        ) : targets.length === 0 ? (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">Hali savdo rejasi kiritilmagan.</p>
        ) : (
          <ul className="space-y-2">
            {targets.map((target) => (
              <li
                key={target.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-neutral-50 px-4 py-3 text-sm dark:bg-neutral-950"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{ownerName(target.userId)}</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {PERIODS.find((period) => period.value === target.period)?.label ?? target.period} · {target.startDate} — {target.endDate}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span className="mr-2 font-semibold tabular-nums">{formatMoneyFromCents(target.targetCents, currency)}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`${ownerName(target.userId)} rejasini tahrirlash`}
                    onClick={() => setForm(toForm(target))}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`${ownerName(target.userId)} rejasini o'chirish`}
                    onClick={() => void handleDelete(target)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export default SalesTargetSettings
