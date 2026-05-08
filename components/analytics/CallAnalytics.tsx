'use client'

import { useState, useEffect } from 'react'
import { Phone, PhoneIncoming, PhoneOutgoing, PhoneMissed, Clock } from 'lucide-react'

interface CallSummary {
  total: number
  incoming: number
  outgoing: number
  missed: number
  avgDurationSeconds: number
  totalDurationSeconds: number
}

interface EmployeeCallStat {
  userId: string
  userName: string
  total: number
  incoming: number
  outgoing: number
  missed: number
  avgDurationSeconds: number
}

interface CallData {
  summary: CallSummary
  employees: EmployeeCallStat[]
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  if (m < 60) return `${m}d ${s}s`
  const h = Math.floor(m / 60)
  return `${h}s ${m % 60}d`
}

export function CallAnalytics({ from, to }: { from?: string; to?: string }) {
  const [data, setData] = useState<CallData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const params = new URLSearchParams()
    if (from) params.set('from', from)
    if (to) params.set('to', to)

    fetch(`/api/analytics/calls?${params}`)
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false) })
      .catch(() => setLoading(false))
  }, [from, to])

  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-6">
        <div className="h-6 w-36 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800 mb-4" />
        <div className="grid grid-cols-4 gap-3">
          {[1, 2, 3, 4].map(i => <div key={i} className="h-20 animate-pulse rounded-lg bg-neutral-200 dark:bg-neutral-800" />)}
        </div>
      </div>
    )
  }

  if (!data) return null

  const { summary, employees } = data
  const stats = [
    { label: "Jami", value: summary.total, icon: Phone, color: "text-orange-500 bg-orange-500/10" },
    { label: "Kiruvchi", value: summary.incoming, icon: PhoneIncoming, color: "text-emerald-500 bg-emerald-500/10" },
    { label: "Chiquvchi", value: summary.outgoing, icon: PhoneOutgoing, color: "text-violet-500 bg-violet-500/10" },
    { label: "Javobsiz", value: summary.missed, icon: PhoneMissed, color: "text-red-500 bg-red-500/10" },
  ]

  return (
    <div className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold">Qo'ng'iroqlar statistikasi</h3>
        <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
          <Clock className="h-3.5 w-3.5" />
          O'rtacha: {formatDuration(summary.avgDurationSeconds)}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="rounded-lg border border-border p-3">
            <div className={`inline-flex h-8 w-8 items-center justify-center rounded-md ${color}`}>
              <Icon className="h-4 w-4" />
            </div>
            <p className="mt-2 text-xl font-bold">{value}</p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{label}</p>
          </div>
        ))}
      </div>

      {employees.length > 0 && (
        <div className="mt-4">
          <h4 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">Xodimlar bo'yicha</h4>
          <div className="space-y-1.5">
            {employees.slice(0, 5).map((emp) => (
              <div key={emp.userId} className="flex items-center justify-between rounded-md border border-border/50 px-3 py-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-orange-500/10 text-[11px] font-bold text-orange-500">
                    {emp.userName.charAt(0).toUpperCase()}
                  </div>
                  <span className="text-xs font-medium">{emp.userName}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
                  <span title="Kiruvchi">{emp.incoming}↓</span>
                  <span title="Chiquvchi">{emp.outgoing}↑</span>
                  <span title="Javobsiz" className="text-red-500">{emp.missed}✕</span>
                  <span className="font-medium text-neutral-950 dark:text-neutral-50">{emp.total} ta</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
