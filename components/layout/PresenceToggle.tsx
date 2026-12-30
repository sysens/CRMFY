'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import { LogIn, Pause, Play, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'

type PresenceStatus = 'ONLINE' | 'AWAY' | 'OFFLINE'
type PresenceAction = 'CLOCK_IN' | 'CLOCK_OUT' | 'GO_AVAILABLE' | 'GO_AWAY'

interface PresenceData {
  status: PresenceStatus
  clockedInAt: string | null
  clockedOutAt: string | null
  totalMinutesToday: number
  onlineMinutesToday?: number
  awayMinutesToday?: number
}

const STATUS_CONFIG: Record<PresenceStatus, { label: string; color: string; dotColor: string }> = {
  ONLINE: { label: 'Liniyada', color: 'text-emerald-600 dark:text-emerald-400', dotColor: 'bg-emerald-500' },
  AWAY: { label: 'Band', color: 'text-amber-600 dark:text-amber-400', dotColor: 'bg-amber-500' },
  OFFLINE: { label: 'Ishda emas', color: 'text-neutral-500 dark:text-neutral-400', dotColor: 'bg-neutral-500/50' },
}

/** CRM ochiq qolib, xodim ketib qolgan bo'lsa, heartbeat to'xtaydi — aks holda u tun bo'yi liniyada turib, lid olaveradi */
const IDLE_LIMIT_MS = 60 * 60 * 1000
const ACTIVITY_EVENTS = ['pointermove', 'pointerdown', 'keydown'] as const
const SAVE_FAILED_MESSAGE = "Holat saqlanmadi, qayta urinib ko'ring"

function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  if (hours === 0) return `${mins} daq`
  return `${hours} soat ${mins} daq`
}

function formatTimer(minutes: number): string {
  const safeMinutes = Math.max(0, minutes)
  const hours = Math.floor(safeMinutes / 60)
  const mins = safeMinutes % 60

  return `${hours}:${String(mins).padStart(2, '0')}`
}

export function PresenceToggle() {
  const [presence, setPresence] = useState<PresenceData | null>(null)
  const [loading, setLoading] = useState(false)
  const [pollingEnabled, setPollingEnabled] = useState(true)
  const [lastFetchedAt, setLastFetchedAt] = useState<number>(Date.now())
  const [now, setNow] = useState<number>(Date.now())

  const fetchPresence = useCallback(async () => {
    if (!pollingEnabled) return

    try {
      const res = await fetch('/api/presence', { credentials: 'include' })
      if (res.status === 401) {
        setPresence(null)
        setPollingEnabled(false)
        return
      }

      if (res.ok) {
        const data = await res.json()
        setPresence(data)
        setLastFetchedAt(Date.now())
      }
    } catch {
      // Ignore
    }
  }, [pollingEnabled])

  useEffect(() => {
    if (!pollingEnabled) return

    let lastActivityAt = Date.now()
    const isIdle = () => Date.now() - lastActivityAt > IDLE_LIMIT_MS
    const markActive = () => {
      const wasIdle = isIdle()
      lastActivityAt = Date.now()
      if (wasIdle) void fetchPresence()
    }

    void fetchPresence()
    // Bu so'rov serverda "xodim shu yerda" belgisi ham (heartbeat)
    const interval = setInterval(() => {
      if (!isIdle()) void fetchPresence()
    }, 60000)
    ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, markActive, { passive: true }))
    return () => {
      clearInterval(interval)
      ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, markActive))
    }
  }, [fetchPresence, pollingEnabled])

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [])

  const updatePresence = useCallback(async (action: PresenceAction) => {
    setLoading(true)
    try {
      const res = await fetchWithCsrf('/api/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (res.status === 401) {
        setPresence(null)
        setPollingEnabled(false)
        return
      }

      if (res.ok) {
        const data = await res.json()
        setPresence(data)
        setLastFetchedAt(Date.now())
        setPollingEnabled(true)
        return
      }
      toast.error(SAVE_FAILED_MESSAGE)
    } catch {
      toast.error(SAVE_FAILED_MESSAGE)
    } finally {
      setLoading(false)
    }
  }, [])

  const status = presence?.status ?? 'OFFLINE'
  const config = STATUS_CONFIG[status]
  const isClockedIn = status !== 'OFFLINE'
  const liveOnlineMinutes =
    (presence?.onlineMinutesToday ?? presence?.totalMinutesToday ?? 0) +
    (status === 'ONLINE' ? Math.max(0, Math.floor((now - lastFetchedAt) / 60000)) : 0)
  const timerMinutes = isClockedIn ? liveOnlineMinutes : 0
  const primaryAction: PresenceAction = status === 'OFFLINE' ? 'CLOCK_IN' : status === 'ONLINE' ? 'GO_AWAY' : 'GO_AVAILABLE'
  const PrimaryIcon = status === 'OFFLINE' ? LogIn : status === 'ONLINE' ? Pause : Play
  const primaryLabel = status === 'OFFLINE' ? 'Ishga kelish' : status === 'ONLINE' ? 'Pauza' : 'Davom etish'

  if (!isClockedIn) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <motion.button
            aria-label={primaryLabel}
            className="flex size-10 items-center justify-center rounded-full border border-border/60 bg-neutral-50/75 dark:bg-neutral-900/60 text-neutral-950 dark:text-neutral-50 shadow-sm backdrop-blur-xl transition hover:bg-neutral-200 dark:hover:bg-neutral-800/80 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={loading}
            initial={{ opacity: 0, scale: 0.88 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.88 }}
            layout
            onClick={() => void updatePresence(primaryAction)}
            type="button"
          >
            <LogIn className="h-4 w-4" />
          </motion.button>
        </TooltipTrigger>
        <TooltipContent>
          <div className="space-y-1">
            <p>{config.label}</p>
            <p>Bugun: {formatMinutes(liveOnlineMinutes)}</p>
            <p>Pauza: {formatMinutes(presence?.awayMinutesToday ?? 0)}</p>
          </div>
        </TooltipContent>
      </Tooltip>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <motion.div
          animate={{ opacity: 1, scale: 1, width: 'auto' }}
          className="flex h-10 items-center gap-2 rounded-full bg-neutral-950 px-2 pr-3 text-white shadow-sm ring-1 ring-white/10 dark:bg-neutral-950"
          exit={{ opacity: 0, scale: 0.96, width: 40 }}
          initial={{ opacity: 0, scale: 0.96, width: 40 }}
          layout
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
        >
          <button
            aria-label={primaryLabel}
            className={cn(
              'flex size-8 items-center justify-center rounded-full text-black transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-60',
              status === 'AWAY' ? 'bg-emerald-400' : 'bg-[#C78C00]'
            )}
            disabled={loading}
            onClick={() => void updatePresence(primaryAction)}
            type="button"
          >
            <PrimaryIcon className="h-4 w-4 fill-current" />
          </button>
          <button
            aria-label="Ishdan ketish"
            className="flex size-8 items-center justify-center rounded-full bg-neutral-50/14 text-white transition hover:bg-neutral-50/22 disabled:cursor-not-allowed disabled:opacity-35"
            disabled={loading || !isClockedIn}
            onClick={() => void updatePresence('CLOCK_OUT')}
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
          {/* Telefonda joy yo'q: raqamlar menyu tugmasini yopib qo'yardi */}
          <div className="hidden items-end gap-1 leading-none sm:flex">
            <span className="mb-0.5 text-[11px] font-bold text-[#F5B400]">Timer</span>
            <span className="font-mono text-2xl font-semibold tabular-nums text-[#F5B400]">
              {formatTimer(timerMinutes)}
            </span>
          </div>
          <span className={cn('sr-only', config.color)}>
            {config.label}: {formatMinutes(timerMinutes)}
          </span>
        </motion.div>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-1">
          <p>{config.label}</p>
          <p>Liniyada: {formatMinutes(liveOnlineMinutes)}</p>
          <p>Pauza: {formatMinutes(presence?.awayMinutesToday ?? 0)}</p>
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
