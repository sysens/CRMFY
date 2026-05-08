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
    <section className="flex h-65 w-full min-w-0 flex-col overflow-hidden rounded-[28px] border border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 font-mono text-neutral-950 dark:text-neutral-50 shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-neutral-900/65">
      <div className="grid shrink-0 grid-cols-2 border-b border-border/70">
        {metrics.map((metric, index) => (
          <div
            key={metric.id}
            className={cn(
              'relative flex min-w-0 flex-col justify-between overflow-hidden px-4 py-2.5',
              index % 2 === 0 ? 'border-r border-border/70' : '',
              index < 2 ? 'border-b border-border/70' : ''
            )}
          >
            <span className="pointer-events-none absolute inset-0 bg-linear-to-br from-white/18 via-white/8 to-transparent opacity-80 dark:from-white/5 dark:via-white/2" />
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="truncate text-[10px] font-bold uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
                  {metric.title}
                </p>
                <p className="mt-2 text-2xl font-black leading-none tracking-tight text-neutral-950 dark:text-neutral-50">
                  {metric.value}
                </p>
              </div>
              <metric.icon className={cn('h-4 w-4 shrink-0', metric.accentClassName)} />
            </div>
            <p className="truncate text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
              {metric.description}
            </p>
          </div>
        ))}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden px-4 py-3">
        <div className="absolute -inset-x-20 -inset-y-12 opacity-95 dark:opacity-100">
          <Beams
            beamHeight={22}
            beamNumber={18}
            beamWidth={2.6}
            lightColor="#ffffff"
            noiseIntensity={1.35}
            rotation={0}
            scale={0.18}
            speed={1.15}
          />
        </div>
        <div className="absolute inset-0 bg-linear-to-r from-card/88 via-card/54 to-card/42 dark:from-black/82 dark:via-black/44 dark:to-black/34" />
        <div className="relative z-10 flex h-full flex-col justify-between">
          <div className="mb-1 flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
                Vazifalar yuklamasi
              </p>
              <p className="mt-1 text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                {urgentCount.toLocaleString()} ta yaqin muddatli vazifa
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xl font-black text-[#FF7A3F]">{pressurePercent}%</span>
              <MoreVertical className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            </div>
          </div>

          <div className="mb-1 grid h-4 grid-cols-[repeat(56,minmax(2px,1fr))] items-end gap-0.75">
            {Array.from({ length: SEGMENT_COUNT }, (_, index) => {
              const isActive = index < activeSegments

              return (
                <motion.span
                  key={index}
                  initial={{ opacity: 0, scaleY: 0.4 }}
                  animate={{ opacity: 1, scaleY: 1 }}
                  transition={{ delay: index * 0.006, duration: 0.18 }}
                  className={cn(
                    'block h-full w-full origin-bottom rounded-full transition-colors',
                    isActive ? 'bg-[#FF7A3F]' : 'bg-neutral-950 dark:bg-neutral-50/25 dark:bg-neutral-50/35'
                  )}
                  style={{ opacity: isActive ? Math.max(0.45, 1 - index * 0.006) : 1 }}
                />
              )
            })}
          </div>

          <div className="flex items-center justify-between gap-4 text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
            <span>{pendingCount.toLocaleString()} jami kutilmoqda</span>
            <span>{Math.max(0, pendingCount - urgentCount).toLocaleString()} keyingi navbat</span>
          </div>
        </div>
      </div>
    </section>
  )
}
