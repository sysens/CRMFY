'use client'

import * as React from 'react'

import { ThemeToggleButton2 } from '@/components/ui/skiper-ui/skiper4'
import { useThemeToggle } from '@/components/ui/skiper-ui/skiper26'
import { cn } from '@/lib/utils'

export function ThemeToggle() {
  const [mounted, setMounted] = React.useState(false)
  const { isDark, toggleTheme } = useThemeToggle({
    blur: true,
    start: 'top-right',
    variant: 'circle-blur',
  })

  React.useEffect(() => {
    setMounted(true)
  }, [])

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
