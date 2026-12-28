import type { Metadata, Viewport } from 'next'
import { headers } from 'next/headers'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NewRelicBrowserAgent } from '@/components/NewRelicBrowserAgent'
import { AppToasters } from '@/components/app-toasters'
import ClickSpark from '@/components/ClickSpark'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ThemeAccentProvider } from '@/components/theme-accent-provider'

export const metadata: Metadata = {
  title: {
    default: 'CRMFY - Biznes uchun universal CRM',
    template: '%s | CRMFY'
  },
  applicationName: 'CRMFY',
  description: 'Savdo voronkalari, omnikanal inbox, telefoniya, avtomatlashtirish va analitika — har qanday soha uchun bitta CRM tizimida.',
  keywords: ['CRMFY', 'CRM', 'savdo voronkasi', 'omnikanal inbox', 'telefoniya', 'avtomatlashtirish', 'biznes boshqaruvi'],
  authors: [{ name: 'CRMFY', url: 'https://crmfy.uz' }],
  creator: 'CRMFY',
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    type: 'website',
    locale: 'uz_UZ',
    siteName: 'CRMFY',
    title: 'CRMFY - Biznes uchun universal CRM',
    description: 'Savdo, mijozlar, xabarlar va jamoani bitta joyda boshqaring.',
    url: 'https://crmfy.uz',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CRMFY - Biznes uchun universal CRM',
    site: '@CRMFY',
    description: 'Savdo, mijozlar, xabarlar va jamoani bitta joyda boshqaring.',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <html lang="uz" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body suppressHydrationWarning className="min-h-screen bg-neutral-50 text-neutral-950 font-sans antialiased dark:bg-neutral-950 dark:text-neutral-50">
        <NewRelicBrowserAgent />
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          nonce={nonce}
        >
          <ThemeAccentProvider>
            <TooltipProvider delayDuration={150}>
              <ClickSpark sparkColor="var(--primary)" sparkSize={8} sparkRadius={18}>
                <ErrorBoundary>
                  <AppToasters />
                  {children}
                </ErrorBoundary>
              </ClickSpark>
            </TooltipProvider>
          </ThemeAccentProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
