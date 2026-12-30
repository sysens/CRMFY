'use client'

import * as React from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { SubscriptionCalendar, type SubscriptionDay } from '@/components/ui/subscription-calendar'
import { useTaskCalendarMonth } from '../hooks/useDashboardWidgetData'
import type { TaskCalendarItem } from '../types'

interface DashboardTaskCalendarProps {
  branchId?: string
}

const MONTHS = [
  'Yanvar',
  'Fevral',
  'Mart',
  'Aprel',
  'May',
  'Iyun',
  'Iyul',
  'Avgust',
  'Sentabr',
  'Oktabr',
  'Noyabr',
  'Dekabr',
] as const

const WEEK_START_MONDAY = 1
const DAYS_IN_WEEK = 7
const MIN_VISIBLE_WEEKS = 5

export function DashboardTaskCalendar({ branchId }: DashboardTaskCalendarProps) {
  const [cursor, setCursor] = React.useState(() => {
    const now = new Date()
    return { year: now.getFullYear(), monthIndex: now.getMonth() }
  })
  const [selectedDay, setSelectedDay] = React.useState<number | null>(null)
  const { year, monthIndex } = cursor
  // Faqat ko'rinayotgan oy serverdan so'raladi (butun yil emas)
  const { data, error, isLoading, mutate } = useTaskCalendarMonth(year, monthIndex, branchId)

  const visibleTasks = React.useMemo(
    () => filterTasksByMonth(data?.tasks ?? [], year, monthIndex),
    [data?.tasks, monthIndex, year]
  )
  const days = React.useMemo(
    () => buildCalendarDays(year, monthIndex, visibleTasks),
    [monthIndex, visibleTasks, year]
  )
  const newTasksCount = React.useMemo(
    () => visibleTasks.filter((task) => isSameMonth(task.createdAt, year, monthIndex)).length,
    [monthIndex, visibleTasks, year]
  )
  const selectedTasks = visibleTasks.filter((task) => localDay(task) === selectedDay)
  // keepPreviousData: oy almashganda `data` hali oldingi oyniki bo'lishi mumkin
  const isMonthLoaded = data?.year === year && data?.monthIndex === monthIndex

  const showMonth = (offset: number) => {
    const next = new Date(year, monthIndex + offset, 1)
    setCursor({ year: next.getFullYear(), monthIndex: next.getMonth() })
    setSelectedDay(null)
  }
  const showToday = () => {
    const now = new Date()
    setCursor({ year: now.getFullYear(), monthIndex: now.getMonth() })
    setSelectedDay(now.getDate())
  }

  return (
    <div aria-busy={isLoading}>
      {/* Yuklanmagan oy "0 ta vazifa" bo'lib ko'rinmasin */}
      {error ? (
        <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 text-xs text-destructive">
          Vazifalarni yuklab bo&apos;lmadi.
          <Button type="button" variant="outline" size="sm" onClick={() => void mutate()}>
            Qayta urinish
          </Button>
        </div>
      ) : isLoading ? (
        <p role="status" className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
          Yuklanmoqda...
        </p>
      ) : null}
      <SubscriptionCalendar
        days={days}
        month={MONTHS[monthIndex]}
        monthlyTotal={visibleTasks.length}
        newCount={newTasksCount}
        onNextMonth={() => showMonth(1)}
        onPrevMonth={() => showMonth(-1)}
        onSelectDay={setSelectedDay}
        onToday={showToday}
        selectedDay={selectedDay}
        showActions={false}
        subscriptionsCount={visibleTasks.length}
        year={year}
      />
      {isMonthLoaded && data?.truncated ? (
        <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
          Vazifalar juda ko&apos;p: oyning faqat birinchi {visibleTasks.length} ta vazifasi ko&apos;rsatilgan.
        </p>
      ) : null}
      {selectedDay !== null && isMonthLoaded ? (
        <div
          aria-live="polite"
          className="mt-2 rounded-2xl border border-border/70 bg-neutral-50/85 p-3 text-xs text-neutral-950 shadow-sm dark:bg-neutral-900/65 dark:text-neutral-50"
        >
          <p className="font-semibold">
            {selectedDay}-{MONTHS[monthIndex].toLowerCase()}:{' '}
            {selectedTasks.length > 0 ? `${selectedTasks.length} ta vazifa` : "vazifa yo'q"}
          </p>
          {selectedTasks.length > 0 ? (
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
              {selectedTasks.map((task) => (
                <li key={task.id} className="flex items-center justify-between gap-2">
                  <Link href={`/tasks?id=${encodeURIComponent(task.id)}`} className="min-w-0 truncate underline-offset-4 hover:underline">
                    {localTime(task)} - {task.title}
                  </Link>
                  <span className="shrink-0 text-neutral-500 dark:text-neutral-400">{task.isDone ? 'bajarilgan' : 'ochiq'}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

// Kun va vaqt server hisoblagan workspace vaqtidan olinadi: brauzer mintaqasida vazifa boshqa kunga tushib qolardi
const localDay = (task: TaskCalendarItem) => Number(task.dueAtLocal.slice(8, 10))
const localTime = (task: TaskCalendarItem) => task.dueAtLocal.slice(11)

function filterTasksByMonth(tasks: TaskCalendarItem[], year: number, monthIndex: number): TaskCalendarItem[] {
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`
  return tasks.filter((task) => task.dueAtLocal.startsWith(monthPrefix))
}

function buildCalendarDays(year: number, monthIndex: number, tasks: TaskCalendarItem[]): SubscriptionDay[] {
  const tasksByDay = new Map<number, TaskCalendarItem[]>()

  for (const task of tasks) {
    const day = localDay(task)
    const current = tasksByDay.get(day) ?? []
    current.push(task)
    tasksByDay.set(day, current)
  }

  const firstDay = new Date(year, monthIndex, 1)
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const prevMonthDays = new Date(year, monthIndex, 0).getDate()
  const firstDayOffset = (firstDay.getDay() - WEEK_START_MONDAY + DAYS_IN_WEEK) % DAYS_IN_WEEK
  const totalCells = Math.max(
    MIN_VISIBLE_WEEKS * DAYS_IN_WEEK,
    Math.ceil((firstDayOffset + daysInMonth) / DAYS_IN_WEEK) * DAYS_IN_WEEK
  )
  const result: SubscriptionDay[] = []

  for (let index = 0; index < totalCells; index += 1) {
    const dayNumber = index - firstDayOffset + 1

    if (dayNumber < 1) {
      result.push({ date: prevMonthDays + dayNumber, isMuted: true })
      continue
    }

    if (dayNumber > daysInMonth) {
      result.push({ date: dayNumber - daysInMonth, isMuted: true })
      continue
    }

    const dayTasks = tasksByDay.get(dayNumber) ?? []
    result.push({
      date: dayNumber,
      indicators: buildIndicators(dayTasks),
      isLogo: buildTaskBadges(dayTasks),
      tooltip: buildDayTooltip(dayNumber, dayTasks),
    })
  }

  return result
}

function buildDayTooltip(dayNumber: number, tasks: TaskCalendarItem[]): string {
  if (tasks.length === 0) {
    return `${dayNumber}-kun: vazifa yo'q`
  }

  const completedCount = tasks.filter((task) => task.isDone).length
  const openCount = tasks.length - completedCount
  const taskLines = tasks
    .slice(0, 4)
    .map((task) => `${localTime(task)} - ${task.title} (${task.isDone ? 'bajarilgan' : 'ochiq'})`)

  const hiddenCount = tasks.length - taskLines.length
  if (hiddenCount > 0) {
    taskLines.push(`yana ${hiddenCount} ta vazifa`)
  }

  return [`${dayNumber}-kun: ${tasks.length} ta vazifa`, `Ochiq: ${openCount}, bajarilgan: ${completedCount}`, ...taskLines].join('\n')
}

function buildIndicators(tasks: TaskCalendarItem[]): React.ReactNode[] | undefined {
  const visibleTasks = tasks.slice(0, 3)
  if (visibleTasks.length === 0) {
    return undefined
  }

  return visibleTasks.map((task) => (
    <span
      className={task.isDone ? 'h-1.5 w-1.5 rounded-full bg-emerald-400' : 'h-1.5 w-1.5 rounded-full bg-[#fa6a2e]'}
      key={task.id}
      title={task.title}
    />
  ))
}

function buildTaskBadges(tasks: TaskCalendarItem[]): React.ReactNode[] | undefined {
  const task = tasks[0]
  if (!task) {
    return undefined
  }

  return [
    <span
      className="flex h-4 min-w-4 items-center justify-center rounded-md bg-[#fa6a2e]/15 px-1 text-[8px] font-black uppercase text-[#fa6a2e]"
      key={task.id}
      title={task.title}
    >
      {getTaskInitials(task.title)}
    </span>,
  ]
}

function getTaskInitials(title: string): string {
  const letters = title
    .trim()
    .split(/\s+/)
    .map((word) => word[0])
    .join('')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .slice(0, 2)

  return letters || 'V'
}

function isSameMonth(value: string, year: number, monthIndex: number): boolean {
  const date = new Date(value)
  return date.getFullYear() === year && date.getMonth() === monthIndex
}
