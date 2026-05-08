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
            toast: 'border-border bg-neutral-50 dark:bg-neutral-900 text-neutral-950 dark:text-neutral-50',
            title: 'text-neutral-950 dark:text-neutral-50',
            description: 'text-neutral-500 dark:text-neutral-400',
            actionButton: 'bg-orange-500 text-white',
            cancelButton: 'bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400',
          },
        }}
      />
    </>
  )
}
