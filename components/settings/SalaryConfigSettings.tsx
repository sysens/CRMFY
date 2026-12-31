"use client"

import { useState, type FormEvent } from "react"
import useSWR from "swr"
import { Loader2, Save, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { fetchWithNetworkError } from "@/lib/client/error-handling"
import { parseMoneyInputToCents } from "@/lib/currency"
import { useUnsavedChanges } from "./unsaved-changes"

const SALARY_CONFIGS_URL = "/api/salary/configs"
const MIN_SALARY_CENTS = 100
const MAX_SALARY_CENTS = 1_000_000_000_000
// Indeks + 1 — ISO hafta kuni
const WEEKDAYS = ["Du", "Se", "Cho", "Pa", "Ju", "Sha", "Ya"]

interface SalaryMember {
  userId: string
  name: string
  config: {
    baseMonthlyCents: number
    workStartTime: string
    workEndTime: string
    workDays: number[]
  } | null
}

async function loadMembers(url: string): Promise<{ members: SalaryMember[] }> {
  const res = await fetchWithNetworkError(url, { credentials: "include" })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || "Yuklashda xatolik")
  return body
}

async function send(url: string, init: RequestInit) {
  const res = await fetchWithCsrf(url, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || "Saqlashda xatolik")
}

const DEFAULT_CONFIG = { baseMonthlyCents: 0, workStartTime: "09:00", workEndTime: "18:00", workDays: [1, 2, 3, 4, 5] }

function SalaryMemberForm({ member, onChanged }: { member: SalaryMember; onChanged: () => Promise<unknown> }) {
  const { confirmAsync } = useConfirmDialog()
  const saved = member.config ?? DEFAULT_CONFIG
  const [amount, setAmount] = useState(member.config ? String(member.config.baseMonthlyCents / 100) : "")
  const [workStartTime, setWorkStartTime] = useState(saved.workStartTime)
  const [workEndTime, setWorkEndTime] = useState(saved.workEndTime)
  const [workDays, setWorkDays] = useState(saved.workDays)
  const [busy, setBusy] = useState(false)
  const fieldId = `salary-${member.userId}`
  useUnsavedChanges(
    parseMoneyInputToCents(amount) !== saved.baseMonthlyCents ||
      workStartTime !== saved.workStartTime ||
      workEndTime !== saved.workEndTime ||
      String(workDays) !== String(saved.workDays)
  )

  const run = async (action: () => Promise<void>, successMessage: string) => {
    setBusy(true)
    try {
      await action()
      toast.success(successMessage)
      await onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Saqlashda xatolik")
    } finally {
      setBusy(false)
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const baseMonthlyCents = parseMoneyInputToCents(amount)
    if (baseMonthlyCents === null || baseMonthlyCents < MIN_SALARY_CENTS || baseMonthlyCents > MAX_SALARY_CENTS) {
      toast.error("Oylik maosh 1 so'mdan 10 milliard so'mgacha bo'lishi kerak, masalan: 5000000")
      return
    }
    if (workDays.length === 0) {
      toast.error("Kamida bitta ish kunini tanlang")
      return
    }
    if (workStartTime >= workEndTime) {
      toast.error("Ish tugash vaqti boshlanish vaqtidan keyin bo'lishi kerak")
      return
    }
    void run(
      () =>
        send(SALARY_CONFIGS_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: member.userId,
            baseMonthlyCents,
            workStartTime,
            workEndTime,
            workDays,
          }),
        }),
      `${member.name}: oylik saqlandi`
    )
  }

  const handleRemove = async () => {
    const confirmed = await confirmAsync({
      title: "Oylikni bekor qilish",
      message: `${member.name} uchun oylik va shtraf hisoblash to'xtatilsinmi?`,
      confirmLabel: "To'xtatish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    await run(
      () => send(`${SALARY_CONFIGS_URL}?userId=${encodeURIComponent(member.userId)}`, { method: "DELETE" }),
      `${member.name}: oylik hisoblash to'xtatildi`
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-label={`${member.name} oyligi`}
      className="space-y-3 rounded-lg border border-border/60 bg-neutral-50 p-4 dark:bg-neutral-950"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="truncate text-sm font-medium">{member.name}</p>
        {member.config ? null : <span className="text-xs text-neutral-500 dark:text-neutral-400">Oylik belgilanmagan</span>}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={`${fieldId}-amount`} className="text-xs">Oylik maosh (so&apos;m)</Label>
          <Input
            id={`${fieldId}-amount`}
            // type="number" emas: brauzer vergulni indamay tashlab, 1000,50 ni 100050 qilib yuboradi
            type="text"
            inputMode="decimal"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${fieldId}-start`} className="text-xs">Ish boshlanishi</Label>
          <Input
            id={`${fieldId}-start`}
            type="time"
            required
            value={workStartTime}
            onChange={(event) => setWorkStartTime(event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${fieldId}-end`} className="text-xs">Ish tugashi</Label>
          <Input
            id={`${fieldId}-end`}
            type="time"
            required
            value={workEndTime}
            onChange={(event) => setWorkEndTime(event.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Ish kunlari" className="flex flex-wrap gap-3">
          {WEEKDAYS.map((label, index) => {
            const day = index + 1
            return (
              <div key={day} className="flex items-center gap-1.5">
                <Checkbox
                  id={`${fieldId}-day-${day}`}
                  checked={workDays.includes(day)}
                  onCheckedChange={(checked) =>
                    setWorkDays((prev) => (checked === true ? [...prev, day].sort() : prev.filter((item) => item !== day)))
                  }
                />
                <Label htmlFor={`${fieldId}-day-${day}`} className="text-xs">{label}</Label>
              </div>
            )
          })}
        </div>
        <div className="flex items-center gap-1">
          {member.config ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={busy}
              aria-label={`${member.name} oyligini bekor qilish`}
              onClick={() => void handleRemove()}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span className="ml-1.5">Saqlash</span>
          </Button>
        </div>
      </div>
    </form>
  )
}

const SalaryConfigSettings = () => {
  const { data, error, isLoading, mutate } = useSWR(SALARY_CONFIGS_URL, loadMembers, { revalidateOnFocus: false })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Xodimlar oyligi</CardTitle>
        <CardDescription>
          Maosh ish kunlariga teng bo&apos;linib, tugagan har bir ish kuni uchun yoziladi va xodimning dashboardida ko&apos;rinadi.
          Hisob saqlangan kundan, yoqilgan shtraflar esa keyingi ish kunidan boshlanadi. Shtraflar xodim bosgan
          &quot;Ishga kelish&quot; va &quot;Ishdan ketish&quot; vaqtiga qarab ayriladi; bayram va ta&apos;til kunlari avtomatik chiqarib tashlanmaydi.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-neutral-500" />
          </div>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : "Yuklashda xatolik"}</p>
        ) : (
          <div className="space-y-3">
            {(data?.members ?? []).map((member) => (
              <SalaryMemberForm key={`${member.userId}:${Boolean(member.config)}`} member={member} onChanged={mutate} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default SalaryConfigSettings
