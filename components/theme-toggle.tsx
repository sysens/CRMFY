'use client'

import * as React from 'react'

import { ThemeToggleButton2 } from '@/components/ui/skiper-ui/skiper4'
import { useThemeToggle } from '@/components/ui/skiper-ui/skiper26'
import { cn } from '@/lib/utils'

const subscribeNoop = () => () => {}

export function ThemeToggle() {
  // Server mavzuni bilmaydi: tugma faqat brauzerda chiziladi
  const mounted = React.useSyncExternalStore(subscribeNoop, () => true, () => false)
  const { isDark, toggleTheme } = useThemeToggle({
    blur: true,
    start: 'top-right',
    variant: 'circle-blur',
  })

  if (!mounted) return null

  return (
    <ThemeToggleButton2
      className={cn(
        'size-10 border border-border/60 p-2 shadow-sm backdrop-blur-xl',
        isDark ? 'bg-neutral-950 text-white' : 'bg-neutral-50/90 text-black'
      )}
      isDark={isDark}
      onToggle={toggleTheme}
    />
  )
}
