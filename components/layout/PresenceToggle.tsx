'use client'

import { useState, useEffect, useCallback } from 'react'
import { LogIn, LogOut, Wifi, WifiOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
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
  OFFLINE: { label: 'Ishda emas', color: 'text-muted-foreground', dotColor: 'bg-muted-foreground/50' },
}

function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  if (hours === 0) return `${mins} daq`
  return `${hours} soat ${mins} daq`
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

    fetchPresence()
    // Poll every 60 seconds
    const interval = setInterval(fetchPresence, 60000)
    return () => clearInterval(interval)
  }, [fetchPresence, pollingEnabled])

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000)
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
      }
    } catch {
      // Ignore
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
  const buttonLabel = status === 'ONLINE' ? formatMinutes(liveOnlineMinutes) : config.label

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "relative h-9 gap-2 rounded-lg px-3 text-xs font-medium transition-all",
                isClockedIn && "bg-emerald-500/10 hover:bg-emerald-500/15"
              )}
              disabled={loading}
            >
              <span className={cn("h-2 w-2 rounded-full", config.dotColor, status === 'ONLINE' && "animate-pulse")} />
              <span className={cn("hidden sm:inline", config.color)}>
                {buttonLabel}
              </span>
              {status === 'AWAY' && (presence?.onlineMinutesToday ?? 0) > 0 && (
                <Badge variant="secondary" className="h-5 text-[10px] px-1.5">
                  {formatMinutes(presence?.onlineMinutesToday ?? 0)}
                </Badge>
              )}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{config.label}</TooltipContent>
      </Tooltip>

      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Ish holati
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        {status === 'OFFLINE' ? (
          <DropdownMenuItem
            onClick={() => void updatePresence('CLOCK_IN')}
            className="gap-2"
          >
            <LogIn className="h-4 w-4 text-emerald-500" />
            <span>Ishga keldim</span>
          </DropdownMenuItem>
        ) : (
          <>
            {status === 'AWAY' && (
              <DropdownMenuItem
                onClick={() => void updatePresence('GO_AVAILABLE')}
                className="gap-2"
              >
                <Wifi className="h-4 w-4 text-emerald-500" />
                <span>Liniyaga chiqish</span>
              </DropdownMenuItem>
            )}
            {status === 'ONLINE' && (
              <DropdownMenuItem
                onClick={() => void updatePresence('GO_AWAY')}
                className="gap-2"
              >
                <WifiOff className="h-4 w-4 text-amber-500" />
                <span>Liniyadan chiqish</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => void updatePresence('CLOCK_OUT')}
              className="gap-2 text-destructive"
            >
              <LogOut className="h-4 w-4" />
              <span>Ishdan ketdim</span>
            </DropdownMenuItem>
          </>
        )}

        {presence && isClockedIn && (
          <>
            <DropdownMenuSeparator />
            <div className="space-y-1 px-2 py-1.5 text-xs text-muted-foreground">
              <div>Liniyada: {formatMinutes(liveOnlineMinutes)}</div>
              <div>Band: {formatMinutes(presence.awayMinutesToday ?? 0)}</div>
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
