'use client'

import * as React from 'react'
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
  const { year, monthIndex } = cursor
  // Faqat ko'rinayotgan oy serverdan so'raladi (butun yil emas)
  const { data } = useTaskCalendarMonth(year, monthIndex, branchId)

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

  return (
    <SubscriptionCalendar
      days={days}
      month={MONTHS[monthIndex]}
      monthlyTotal={visibleTasks.length}
      newCount={newTasksCount}
      onNextMonth={() =>
        setCursor((previous) =>
          previous.monthIndex === 11
            ? { year: previous.year + 1, monthIndex: 0 }
            : { year: previous.year, monthIndex: previous.monthIndex + 1 }
        )
      }
      onPrevMonth={() =>
        setCursor((previous) =>
          previous.monthIndex === 0
            ? { year: previous.year - 1, monthIndex: 11 }
            : { year: previous.year, monthIndex: previous.monthIndex - 1 }
        )
      }
      showActions={false}
      subscriptionsCount={visibleTasks.length}
      year={year}
    />
  )
}

function filterTasksByMonth(tasks: TaskCalendarItem[], year: number, monthIndex: number): TaskCalendarItem[] {
  return tasks.filter((task) => isSameMonth(task.dueAt, year, monthIndex))
}

function buildCalendarDays(year: number, monthIndex: number, tasks: TaskCalendarItem[]): SubscriptionDay[] {
  const tasksByDay = new Map<number, TaskCalendarItem[]>()

  for (const task of tasks) {
    const dueAt = new Date(task.dueAt)
    const day = dueAt.getDate()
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
    .map((task) => {
      const dueAt = new Date(task.dueAt)
      const time = dueAt.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })
      return `${time} - ${task.title} (${task.isDone ? 'bajarilgan' : 'ochiq'})`
    })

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
