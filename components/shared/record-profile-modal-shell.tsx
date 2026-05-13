'use client'

import type { ReactNode } from 'react'
import { Check, X } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface RecordProfileMetaItem {
  icon?: ReactNode
  label: ReactNode
}

export interface RecordProfileAction {
  disabled?: boolean
  icon?: ReactNode
  label: string
  loading?: boolean
  onClick: () => void
  tone?: 'primary' | 'secondary' | 'ghost'
}

export interface RecordProfileTab<TValue extends string> {
  icon?: ReactNode
  label: string
  value: TValue
}

interface RecordProfileModalShellProps<TValue extends string> {
  actions?: RecordProfileAction[]
  activeTab: TValue
  avatarFallback: string
  avatarImageUrl?: string | null
  children: ReactNode
  chips?: string[]
  coverClassName?: string
  footer?: ReactNode
  metaItems?: RecordProfileMetaItem[]
  onClose: () => void
  onTabChange: (value: TValue) => void
  subtitle?: ReactNode
  tabs: RecordProfileTab<TValue>[]
  title: string
  verified?: boolean
}

function actionClassName(tone: RecordProfileAction['tone']) {
  if (tone === 'primary') {
    return 'border-neutral-950 bg-neutral-950 text-white hover:bg-neutral-800 dark:border-neutral-950 dark:bg-neutral-950 dark:text-white'
  }

  if (tone === 'ghost') {
    return 'border-transparent bg-transparent text-neutral-600 shadow-none hover:bg-neutral-100 hover:text-neutral-950'
  }

  return 'border-neutral-200 bg-white text-neutral-950 shadow-sm hover:bg-neutral-50'
}

export function RecordProfileModalShell<TValue extends string>({
  actions = [],
  activeTab,
  avatarFallback,
  avatarImageUrl,
  children,
  chips = [],
  coverClassName,
  footer,
  metaItems = [],
  onClose,
  onTabChange,
  subtitle,
  tabs,
  title,
  verified = false,
}: RecordProfileModalShellProps<TValue>) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[22px] bg-white text-neutral-950 dark:bg-white dark:text-neutral-950">
      <div
        className={cn(
          'relative h-32 shrink-0 bg-[linear-gradient(135deg,rgba(217,221,226,0.92),rgba(164,169,178,0.78)),url("/ws-bg.jpg")] bg-cover bg-center',
          coverClassName
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="absolute right-4 top-4 h-9 w-9 rounded-full bg-white/80 text-neutral-700 shadow-sm backdrop-blur hover:bg-white hover:text-neutral-950"
          aria-label="Yopish"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      <div className="-mt-12 shrink-0 px-6 pb-4 sm:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <Avatar className="h-24 w-24 border-4 border-white bg-neutral-100 shadow-sm">
            {avatarImageUrl ? <AvatarImage src={avatarImageUrl} alt={title} /> : null}
            <AvatarFallback className="bg-neutral-100 text-xl font-bold text-neutral-950">
              {avatarFallback}
            </AvatarFallback>
          </Avatar>

          {actions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              {actions.map((action) => (
                <Button
                  key={action.label}
                  type="button"
                  variant="outline"
                  disabled={action.disabled || action.loading}
                  onClick={action.onClick}
                  className={cn('h-9 rounded-xl px-3 text-xs font-semibold', actionClassName(action.tone))}
                >
                  {action.icon ? <span className="mr-2 [&>svg]:h-3.5 [&>svg]:w-3.5">{action.icon}</span> : null}
                  {action.label}
                </Button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="mt-3 space-y-3">
          <div>
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-xl font-bold leading-tight text-neutral-950">{title}</h2>
              {verified ? (
                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-500 text-white">
                  <Check className="h-2.5 w-2.5" aria-hidden="true" />
                </span>
              ) : null}
            </div>
            {subtitle ? <div className="mt-1 text-sm text-neutral-500">{subtitle}</div> : null}
          </div>

          {metaItems.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
              {metaItems.map((item, index) => (
                <div key={index} className="flex min-w-0 items-center gap-1.5">
                  {item.icon ? <span className="shrink-0 text-neutral-400 [&>svg]:h-3.5 [&>svg]:w-3.5">{item.icon}</span> : null}
                  <span className="truncate">{item.label}</span>
                </div>
              ))}
            </div>
          ) : null}

          {chips.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {chips.map((chip) => (
                <span
                  key={chip}
                  className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 shadow-sm"
                >
                  {chip}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="shrink-0 border-y border-neutral-200 px-6 sm:px-8">
        <div className="flex gap-5 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = tab.value === activeTab

            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => onTabChange(tab.value)}
                className={cn(
                  'flex h-12 shrink-0 items-center gap-2 border-b-2 px-0 text-xs font-semibold transition-colors',
                  isActive
                    ? 'border-neutral-950 text-neutral-950'
                    : 'border-transparent text-neutral-400 hover:text-neutral-700'
                )}
              >
                {tab.icon ? <span className="[&>svg]:h-3.5 [&>svg]:w-3.5">{tab.icon}</span> : null}
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 sm:px-8">{children}</div>

      {footer ? (
        <div className="shrink-0 border-t border-neutral-200 bg-white px-6 py-4 sm:px-8">{footer}</div>
      ) : null}
    </div>
  )
}
