'use client'

import { useMemo } from 'react'
import { motion } from 'framer-motion'
import { AlertCircle, BriefcaseBusiness, CalendarClock, Clock3, MoreVertical, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import Beams from '@/components/Beams'
import type { TaskStats } from './types'

interface DashboardWorkloadCardProps {
  tasks: TaskStats | null
}

interface WorkloadMetric {
  id: string
  title: string
  value: string
  description: string
  icon: LucideIcon
  accentClassName: string
}

const SEGMENT_COUNT = 56

export function DashboardWorkloadCard({ tasks }: DashboardWorkloadCardProps) {
  const overdueCount = tasks?.overdueCount ?? 0
  const todayCount = tasks?.todayCount ?? 0
  const tomorrowCount = tasks?.tomorrowCount ?? 0
  const pendingCount = tasks?.totalPendingCount ?? 0
  const urgentCount = overdueCount + todayCount
  const pressurePercent = pendingCount > 0 ? Math.min(100, Math.round((urgentCount / pendingCount) * 100)) : 0
  const activeSegments = Math.round((pressurePercent / 100) * SEGMENT_COUNT)

  const metrics = useMemo<WorkloadMetric[]>(
    () => [
      {
        id: 'overdue',
        title: "Muddati o'tgan",
        value: overdueCount.toLocaleString(),
        description: "Zudlik bilan ko'rib chiqiladi",
        icon: AlertCircle,
        accentClassName: 'text-[#FF7A3F]',
      },
      {
        id: 'today',
        title: 'Bugun',
        value: todayCount.toLocaleString(),
        description: 'Bugungi rejalangan vazifalar',
        icon: CalendarClock,
        accentClassName: 'text-[#2B7FFF]',
      },
      {
        id: 'tomorrow',
        title: 'Ertaga',
        value: tomorrowCount.toLocaleString(),
        description: 'Yaqin muddatdagi ishlar',
        icon: Clock3,
        accentClassName: 'text-[#00B8DB]',
      },
      {
        id: 'pending',
        title: 'Kutilmoqda',
        value: pendingCount.toLocaleString(),
        description: 'Barcha ochiq vazifalar',
        icon: BriefcaseBusiness,
        accentClassName: 'text-[#10B981]',
      },
    ],
    [overdueCount, pendingCount, todayCount, tomorrowCount]
  )

  return (
    <section className="h-[260px] w-full min-w-0 overflow-hidden rounded-[28px] border border-border/70 bg-card/70 font-mono text-card-foreground shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-[#171717]/65">
      <div className="grid grid-cols-2 border-b border-border/70">
        {metrics.map((metric, index) => (
          <div
            key={metric.id}
            className={cn(
              'relative flex min-w-0 flex-col justify-between bg-white/25 px-4 py-2.5 backdrop-blur-xl dark:bg-white/[0.02]',
              index % 2 === 0 ? 'border-r border-border/70' : '',
              index < 2 ? 'border-b border-border/70' : ''
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="truncate text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  {metric.title}
                </p>
                <p className="mt-2 text-2xl font-black leading-none tracking-tight text-foreground">
                  {metric.value}
                </p>
              </div>
              <metric.icon className={cn('h-4 w-4 shrink-0', metric.accentClassName)} />
            </div>
            <p className="truncate text-[10px] font-semibold text-muted-foreground">
              {metric.description}
            </p>
          </div>
        ))}
      </div>

      <div className="relative space-y-3 overflow-hidden px-4 py-3">
        <div className="absolute inset-0 opacity-70 dark:opacity-90">
          <Beams
            beamHeight={14}
            beamNumber={10}
            beamWidth={1.4}
            lightColor="#FF7A3F"
            noiseIntensity={0.75}
            rotation={10}
            scale={0.18}
            speed={1.15}
          />
        </div>
        <div className="absolute inset-0 bg-gradient-to-r from-card/95 via-card/80 to-card/70 dark:from-black/90 dark:via-black/70 dark:to-black/60" />
        <div className="relative z-10 mb-1 flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Vazifalar yuklamasi
            </p>
            <p className="mt-1 text-sm font-semibold text-foreground">
              {urgentCount.toLocaleString()} ta yaqin muddatli vazifa
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xl font-black text-[#FF7A3F]">{pressurePercent}%</span>
            <MoreVertical className="h-4 w-4 text-muted-foreground" />
          </div>
        </div>

        <div className="relative z-10 mb-1 flex h-4 items-end gap-0.75">
          {Array.from({ length: SEGMENT_COUNT }, (_, index) => {
            const isActive = index < activeSegments

            return (
              <motion.span
                key={index}
                initial={{ opacity: 0, scaleY: 0.4 }}
                animate={{ opacity: 1, scaleY: 1 }}
                transition={{ delay: index * 0.006, duration: 0.18 }}
                className={cn(
                  'h-full flex-1 origin-bottom rounded-full transition-colors',
                  isActive ? 'bg-[#FF7A3F]' : 'bg-muted-foreground/25 dark:bg-white/20'
                )}
                style={{ opacity: isActive ? Math.max(0.45, 1 - index * 0.006) : 1 }}
              />
            )
          })}
        </div>

        <div className="relative z-10 flex items-center justify-between gap-4 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          <span>{pendingCount.toLocaleString()} jami kutilmoqda</span>
          <span>{Math.max(0, pendingCount - urgentCount).toLocaleString()} keyingi navbat</span>
        </div>
      </div>
    </section>
  )
}
