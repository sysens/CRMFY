'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardInner } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

export interface IntegrationCardProps {
  icon: React.ReactNode
  title: string
  description: string
  /** Shown under "Online"/"Offline" on the right (e.g. @username) */
  statusSubtitle?: string
  status?: 'online' | 'offline'
  gradientClass?: string
  children?: React.ReactNode
  onDisconnect?: () => void
  onAction?: () => void
  actionLabel?: string
  onManage?: () => void
  manageLabel?: string
  className?: string
  loading?: boolean
  actionDisabled?: boolean
  disconnectDisabled?: boolean
  compact?: boolean
  /** Shown at card end to the right of Uzish (e.g. connection error message) */
  footerNote?: string
}

const IntegrationCard = React.forwardRef<HTMLDivElement, IntegrationCardProps>(
  (
    {
      icon,
      title,
      description,
      statusSubtitle,
      status = 'offline',
      gradientClass = 'from-primary to-primary/80',
      children,
      onDisconnect,
      onAction,
      actionLabel = 'Ulash',
      onManage,
      manageLabel = 'Boshqarish',
      className,
      loading = false,
      actionDisabled = false,
      disconnectDisabled = false,
      compact = true,
      footerNote,
    },
    ref
  ) => {
    const hasChildren = !!children
    return (
      <Card ref={ref} className={cn('w-full', compact && 'py-0 p-1.5 sm:max-w-70', className)}>
        <CardContent className={cn(compact ? 'p-3' : 'p-5')}>
          <div className={cn('flex justify-between', compact ? 'gap-2 mb-2' : 'mb-4 gap-3')}>
            <div className={cn('flex items-center min-w-0', compact ? 'gap-2' : 'gap-3')}>
              <div
                className={cn(
                  'flex items-center justify-center rounded-lg bg-linear-to-br shrink-0',
                  compact ? 'w-9 h-9' : 'w-11 h-11 rounded-xl shadow-lg',
                  gradientClass
                )}
              >
                {icon}
              </div>
              <div className="min-w-0">
                <h3 className={cn('font-semibold text-neutral-950 dark:text-neutral-50 truncate', compact && 'text-sm')}>{title}</h3>
                <p className={cn('text-neutral-500 dark:text-neutral-400 truncate', compact ? 'text-xs' : 'text-sm')}>{description}</p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-0 shrink-0 justify-between">
              {loading ? (
                <span className="text-[10px] text-neutral-500 dark:text-neutral-400">...</span>
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        'rounded-full',
                        compact ? 'w-1.5 h-1.5' : 'w-2 h-2',
                        status === 'online'
                          ? 'bg-emerald-500 shadow-sm shadow-emerald-500/50'
                          : 'bg-neutral-500/50'
                      )}
                    />
                    <span className={cn('text-neutral-500 dark:text-neutral-400', compact ? 'text-[10px]' : 'text-xs')}>
                      {status === 'online' ? 'Online' : 'Offline'}
                    </span>
                  </div>
                  {statusSubtitle ? (
                    <span className={cn('text-neutral-500 dark:text-neutral-400 truncate max-w-30! text-right', compact ? 'text-[10px]' : 'text-xs')}>
                      {statusSubtitle}
                    </span>
                  ) : null}
                </>
              )}
            </div>
          </div>

          {hasChildren && (
            <CardInner className={cn(compact ? 'mb-2' : 'mb-4')}>
              {children}
            </CardInner>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            {onDisconnect && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onDisconnect}
                disabled={disconnectDisabled}
                className={cn('text-neutral-500 dark:text-neutral-400 hover:text-destructive', compact && 'h-7 text-xs px-2')}
              >
                Uzish
              </Button>
            )}
            {footerNote ? (
              <span className={cn('text-neutral-500 dark:text-neutral-400 truncate min-w-0 flex-1', compact ? 'text-[10px]' : 'text-xs')} title={footerNote}>
                {footerNote}
              </span>
            ) : null}
            {onManage && (
              <Button
                size="sm"
                onClick={onManage}
                className={cn('ml-auto bg-linear-to-r', gradientClass, compact && 'h-7 text-xs px-2')}
              >
                {manageLabel}
              </Button>
            )}
            {onAction && (
              <Button
                size="sm"
                onClick={onAction}
                disabled={actionDisabled}
                className={cn('ml-auto bg-linear-to-r', gradientClass, compact && 'h-7 text-xs px-2')}
              >
                {actionLabel}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    )
  }
)
IntegrationCard.displayName = 'IntegrationCard'

const TelegramCard = React.forwardRef<HTMLDivElement, Omit<IntegrationCardProps, 'gradientClass'>>(
  (props, ref) => (
    <IntegrationCard ref={ref} gradientClass="from-primary to-primary/80" {...props} />
  )
)
TelegramCard.displayName = 'TelegramCard'

const WhatsAppCard = React.forwardRef<HTMLDivElement, Omit<IntegrationCardProps, 'gradientClass'>>(
  (props, ref) => (
    <IntegrationCard ref={ref} gradientClass="from-green-500 to-emerald-600" {...props} />
  )
)
WhatsAppCard.displayName = 'WhatsAppCard'

const InstagramCard = React.forwardRef<HTMLDivElement, Omit<IntegrationCardProps, 'gradientClass'>>(
  (props, ref) => (
    <IntegrationCard
      ref={ref}
      gradientClass="from-primary via-destructive to-amber-500"
      {...props}
    />
  )
)
InstagramCard.displayName = 'InstagramCard'

const FacebookCard = React.forwardRef<HTMLDivElement, Omit<IntegrationCardProps, 'gradientClass'>>(
  (props, ref) => (
    <IntegrationCard ref={ref} gradientClass="from-primary to-primary/80" {...props} />
  )
)
FacebookCard.displayName = 'FacebookCard'

const TikTokCard = React.forwardRef<HTMLDivElement, Omit<IntegrationCardProps, 'gradientClass'>>(
  (props, ref) => (
    <IntegrationCard
      ref={ref}
      gradientClass="from-gray-800 via-gray-700 to-gray-900 dark:from-gray-200 dark:via-gray-300 dark:to-gray-100 dark:text-gray-900"
      {...props}
    />
  )
)
TikTokCard.displayName = 'TikTokCard'

export {
  IntegrationCard,
  TelegramCard,
  WhatsAppCard,
  InstagramCard,
  FacebookCard,
  TikTokCard,
}
