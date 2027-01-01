'use client'

import type { ReactNode } from 'react'
import { X } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface RecordProfileMetaItem {
  icon?: ReactNode
  label: ReactNode
}

export interface RecordProfileTab<TValue extends string> {
  icon?: ReactNode
  label: string
  value: TValue
}

interface RecordProfileModalShellProps<TValue extends string> {
  activeTab: TValue
  avatarFallback: string
  avatarImageUrl?: string | null
  children: ReactNode
  chips?: string[]
  contentClassName?: string
  coverClassName?: string
  footer?: ReactNode
  metaItems?: RecordProfileMetaItem[]
  onClose: () => void
  onTabChange: (value: TValue) => void
  showTabs?: boolean
  sidePanels?: ReactNode
  subtitle?: ReactNode
  tabs: RecordProfileTab<TValue>[]
  title: string
}

export function RecordProfileModalShell<TValue extends string>({
  activeTab,
  avatarFallback,
  avatarImageUrl,
  children,
  chips = [],
  contentClassName,
  coverClassName,
  footer,
  metaItems = [],
  onClose,
  onTabChange,
  showTabs = true,
  sidePanels,
  subtitle,
  tabs,
  title,
}: RecordProfileModalShellProps<TValue>) {
  const [statusChip, ...detailChips] = chips
  const tabBarVisible = showTabs && tabs.length > 0

  const primaryPanel = (
    <section
      className={cn(
        'flex h-full min-h-0 flex-col overflow-hidden rounded-xl bg-neutral-50 text-neutral-950 dark:bg-neutral-900 dark:text-neutral-50',
        // Tor ekranda har panel butun balandlikni oladi va oyna aylantiriladi: yarmida maydonlarga joy qolmaydi
        sidePanels ? 'min-w-0 flex-1 basis-1/2 max-lg:basis-full max-lg:shrink-0' : 'w-full'
      )}
    >
      <div className={cn('relative shrink-0 border-b border-border px-5 pb-4 pt-5', coverClassName)}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="absolute right-3 top-3 h-8 w-8 rounded-full text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 hover:text-neutral-950 dark:hover:text-neutral-50"
          aria-label="Yopish"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>

        <div className="flex items-start gap-3 pr-10">
          <Avatar className="h-12 w-12 shrink-0 border border-border bg-neutral-200 dark:bg-neutral-800">
            {avatarImageUrl ? <AvatarImage src={avatarImageUrl} alt={title} /> : null}
            <AvatarFallback className="bg-neutral-200 dark:bg-neutral-800 text-sm font-bold text-neutral-950 dark:text-neutral-50">
              {avatarFallback}
            </AvatarFallback>
          </Avatar>

          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-semibold leading-tight">{title}</h2>
              {statusChip ? (
                <span className="rounded-full border border-border bg-neutral-200 dark:bg-neutral-800 px-2 py-0.5 text-xs">
                  {statusChip}
                </span>
              ) : null}
            </div>
            {subtitle ? <div className="mt-1 truncate text-xs text-neutral-500 dark:text-neutral-400">{subtitle}</div> : null}

            {metaItems.length > 0 ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                {metaItems.map((item, index) => (
                  <div key={index} className="flex min-w-0 items-center gap-1.5">
                    {item.icon ? <span className="shrink-0 text-neutral-500 dark:text-neutral-400 [&>svg]:h-3 [&>svg]:w-3">{item.icon}</span> : null}
                    <span className="truncate">{item.label}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {detailChips.length > 0 ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {detailChips.map((chip) => (
                  <span
                    key={chip}
                    className="rounded-md border border-border bg-neutral-50 dark:bg-neutral-950 px-2 py-0.5 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {tabBarVisible ? (
        <div className="shrink-0 border-b border-border px-5">
          <div role="tablist" aria-label="Oyna bo'limlari" className="flex gap-5 overflow-x-auto">
            {tabs.map((tab) => {
              const isActive = tab.value === activeTab

              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  id={`tab-${tab.value}`}
                  aria-selected={isActive}
                  aria-controls={isActive ? `tab-panel-${tab.value}` : undefined}
                  onClick={() => onTabChange(tab.value)}
                  className={cn(
                    'flex h-11 shrink-0 items-center gap-2 border-b-2 px-0 text-sm font-medium transition-colors',
                    isActive
                      ? 'border-primary text-primary-strong'
                      : 'border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50'
                  )}
                >
                  {tab.icon ? <span className="[&>svg]:h-3.5 [&>svg]:w-3.5">{tab.icon}</span> : null}
                  {tab.label}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      <div className={cn('min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5', contentClassName)}>
        {children}
      </div>

      {footer ? (
        <div className="shrink-0 border-t border-border px-4 py-3 sm:px-5">{footer}</div>
      ) : null}
    </section>
  )

  if (sidePanels) {
    return (
      <div className="flex h-full min-h-0 w-full gap-4 max-lg:flex-col max-lg:overflow-y-auto">
        {primaryPanel}
        <aside className="min-h-0 min-w-0 flex-1 basis-1/2 max-lg:basis-full max-lg:shrink-0">{sidePanels}</aside>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 w-full">
      {primaryPanel}
    </div>
  )
}
