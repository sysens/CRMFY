'use client'

import { Toaster as SileoToaster } from 'sileo'
import { Toaster } from 'sonner'
import { useTheme } from 'next-themes'

export function AppToasters() {
  const { resolvedTheme } = useTheme()
  const theme = resolvedTheme === 'dark' ? 'dark' : 'light'

  return (
    <>
      <SileoToaster
        position="top-center"
        offset={{ top: 20 }}
        theme={theme}
        options={{
          roundness: 12,
          fill: 'var(--card)',
        }}
      />
      <Toaster
        position="top-right"
        richColors
        theme={theme}
        toastOptions={{
          classNames: {
            toast: 'border-border bg-card text-card-foreground',
            title: 'text-card-foreground',
            description: 'text-muted-foreground',
            actionButton: 'bg-primary text-primary-foreground',
            cancelButton: 'bg-muted text-muted-foreground',
          },
        }}
      />
    </>
  )
}
