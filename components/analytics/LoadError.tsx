'use client'

import { RefreshCcw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface LoadErrorProps {
  message: string
  onRetry: () => void
  isRetrying: boolean
  className?: string
}

export function LoadError({ message, onRetry, isRetrying, className }: LoadErrorProps) {
  return (
    <div role="alert" className={cn('text-sm text-neutral-500 dark:text-neutral-400', className)}>
      <p>{message}</p>
      <Button type="button" variant="outline" size="sm" className="mt-3 h-7 px-2 text-xs" onClick={onRetry} disabled={isRetrying}>
        <RefreshCcw className={cn('mr-1.5 h-3.5 w-3.5', isRetrying && 'animate-spin')} />
        Qayta urinish
      </Button>
    </div>
  )
}
