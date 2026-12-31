'use client'

import { useEffect, useMemo, useState } from 'react'
import { Activity, Clock, Loader2, TimerReset, Users } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatUzDate } from '@/lib/shared/uz-date'
import { fetchWithNetworkError } from '@/lib/client/error-handling'

type PresenceStatus = 'ONLINE' | 'AWAY' | 'OFFLINE'

interface PresenceDailyStat {
  userId: string
  user: {
    id: string
    name: string | null
    email: string
  }
  status: PresenceStatus
  clockInCount: number
  firstClockIn: string | null
  lastAction: string | null
  onlineMinutes: number
  awayMinutes: number
  offlineMinutes: number
  statusTransitions: number
  intervalStart: string
  intervalEnd: string
}

interface PresenceHistoryResponse {
  /** false: server faqat so'rov egasining o'z yozuvlarini qaytargan */
  canViewAll?: boolean
  dailyStats?: PresenceDailyStat[]
  error?: string
}

function formatMinutes(minutes: number): string {
  const safeMinutes = Math.max(0, Math.round(minutes))
  const hours = Math.floor(safeMinutes / 60)
  const mins = safeMinutes % 60
  if (hours === 0) return `${mins} daq`
  return `${hours} soat ${mins} daq`
}

function formatDateTime(value: string | null): string {
  return value ? formatUzDate(value, { year: true, time: true }) : '-'
}

function statusLabel(status: PresenceStatus): string {
  if (status === 'ONLINE') return 'Liniyada'
  if (status === 'AWAY') return 'Pauza'
  return 'Ishda emas'
}

/** Sarlavhadagi ish vaqti tugmalari bilan bir xil nomlar */
const ACTION_LABELS: Record<string, string> = {
  CLOCK_IN: 'Ishga kelish',
  GO_AWAY: 'Pauza',
  GO_AVAILABLE: 'Davom etish',
  CLOCK_OUT: 'Ishdan ketish',
}

export function PresenceHistoryPage() {
  /** YYYY-MM-DD; bo'sh — bugun (kun chegarasini server workspace vaqti bo'yicha aniqlaydi) */
  const [day, setDay] = useState('')
  const [refreshCount, setRefreshCount] = useState(0)
  const [stats, setStats] = useState<PresenceDailyStat[]>([])
  const [ownOnly, setOwnOnly] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Ekrandagi javob joriy so'rovniki bo'lmaguncha — yuklanmoqda
  const requestKey = `${day}#${refreshCount}`
  const [settledKey, setSettledKey] = useState<string | null>(null)
  const loading = settledKey !== requestKey
  const error = loading ? null : loadError
  // A → B → A tez almashsa ham A'ning eski javobi "yuklangan" deb ko'rinmasin
  if (loading && settledKey !== null) setSettledKey(null)

  useEffect(() => {
    // Kun almashsa, oldingi kunning kechikkan javobi yangisining ustidan yozilmasin
    const controller = new AbortController()
    const { signal } = controller
    const loadHistory = async () => {
      try {
        const params = new URLSearchParams({ limit: '100', ...(day ? { from: day, to: day } : {}) })
        const response = await fetchWithNetworkError(`/api/presence/history?${params}`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          signal,
        })
        const body = (await response.json().catch(() => ({}))) as PresenceHistoryResponse
        if (signal.aborted) return
        if (!response.ok) {
          throw new Error(body.error || "Ish vaqti tarixini yuklab bo'lmadi")
        }
        setStats(Array.isArray(body.dailyStats) ? body.dailyStats : [])
        setOwnOnly(body.canViewAll === false)
        setLoadError(null)
      } catch (err) {
        if (signal.aborted) return
        setStats([])
        setLoadError(err instanceof Error ? err.message : "Ish vaqti tarixini yuklab bo'lmadi")
      } finally {
        if (!signal.aborted) setSettledKey(requestKey)
      }
    }

    void loadHistory()
    return () => controller.abort()
  }, [day, requestKey])

  const totals = useMemo(
    () => ({
      employees: stats.length,
      online: stats.reduce((sum, item) => sum + item.onlineMinutes, 0),
      away: stats.reduce((sum, item) => sum + item.awayMinutes, 0),
      transitions: stats.reduce((sum, item) => sum + item.statusTransitions, 0),
    }),
    [stats]
  )

  return (
    <div className="max-w-7xl space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Ish vaqti tarixi</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            {ownOnly
              ? "Bu yerda faqat o'zingizning ish vaqtingiz ko'rinadi. Barcha xodimlarni ko'rish uchun rolingizda Sozlamalarni tahrirlash huquqi bo'lishi kerak."
              : "Xodimlarning ishga kelishi, liniyada bo'lgan va pauzadagi vaqtlari."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="presence-day">Kun</Label>
          <Input
            id="presence-day"
            type="date"
            className="w-40"
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
          <Button type="button" variant="outline" onClick={() => setRefreshCount((count) => count + 1)} disabled={loading}>
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <TimerReset className="mr-2 h-4 w-4" />}
            Yangilash
          </Button>
        </div>
      </div>

      {/* Xatoda jami vaqtlar 0 bo'lib ko'rinmasin: bu haqiqiy natijaga o'xshaydi */}
      {error ? null : (
        <div className="grid gap-3 md:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Xodimlar</CardDescription>
              <CardTitle className="flex items-center gap-2 text-2xl">
                <Users className="h-5 w-5 text-neutral-500 dark:text-neutral-400" />
                {totals.employees}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Liniyada</CardDescription>
              <CardTitle className="flex items-center gap-2 text-2xl">
                <Clock className="h-5 w-5 text-emerald-500" />
                {formatMinutes(totals.online)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Pauza</CardDescription>
              <CardTitle className="flex items-center gap-2 text-2xl">
                <Clock className="h-5 w-5 text-amber-500" />
                {formatMinutes(totals.away)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Status almashinuvi</CardDescription>
              <CardTitle className="flex items-center gap-2 text-2xl">
                <Activity className="h-5 w-5 text-orange-500" />
                {totals.transitions}
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Xodimlar kesimida</CardTitle>
          <CardDescription>
            {day ? `${day.split('-').reverse().join('.')} kuni` : 'Bugungi interval'} bo'yicha KPI uchun asosiy ko'rsatkichlar.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-neutral-500 dark:text-neutral-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Yuklanmoqda...
            </div>
          ) : error ? (
            <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Xodim</TableHead>
                    <TableHead>Hozirgi holat</TableHead>
                    <TableHead>Liniyada</TableHead>
                    <TableHead>Pauza</TableHead>
                    <TableHead>Ishga kelish</TableHead>
                    <TableHead>Almashuvlar</TableHead>
                    <TableHead>Oxirgi amal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stats.map((item) => (
                    <TableRow key={item.userId}>
                      <TableCell>
                        <div className="font-medium">{item.user.name || item.user.email}</div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400">{item.user.email}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={item.status === 'ONLINE' ? 'default' : 'secondary'}>
                          {statusLabel(item.status)}
                        </Badge>
                      </TableCell>
                      <TableCell>{formatMinutes(item.onlineMinutes)}</TableCell>
                      <TableCell>{formatMinutes(item.awayMinutes)}</TableCell>
                      <TableCell>{formatDateTime(item.firstClockIn)}</TableCell>
                      <TableCell>{item.statusTransitions}</TableCell>
                      <TableCell>{item.lastAction ? ACTION_LABELS[item.lastAction] ?? item.lastAction : '-'}</TableCell>
                    </TableRow>
                  ))}

                  {stats.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-24 text-center text-sm text-neutral-500 dark:text-neutral-400">
                        Hozircha ish vaqti yozuvlari yo'q.
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
