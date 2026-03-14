import type { Metadata, Viewport } from 'next'
import { headers } from 'next/headers'
import Script from 'next/script'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NewRelicBrowserAgent } from '@/components/NewRelicBrowserAgent'
import { AppToasters } from '@/components/app-toasters'

export const metadata: Metadata = {
  title: {
    default: 'CRMFY - Ta\'lim Agentliklari uchun CRM',
    template: '%s | CRMFY'
  },
  applicationName: 'CRMFY',
  description: 'Chet elga o\'qishga yuboruvchi agentliklar uchun maxsus CRM. Talabalar, universitetlar, arizalar va to\'lovlarni bir joydan boshqaring.',
  keywords: ['CRMFY', 'ta\'lim agentlik', 'study abroad', 'talaba CRM', 'universitet', 'ariza boshqaruv', 'o\'qishga yuborish'],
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
    title: 'CRMFY - Ta\'lim Agentliklari uchun CRM',
    description: 'Chet elga o\'qishga yuboruvchi agentliklar uchun maxsus CRM tizimi',
    url: 'https://crmfy.uz',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CRMFY - Ta\'lim Agentliklari uchun CRM',
    site: '@CRMFY',
    description: 'Chet elga o\'qishga yuboruvchi agentliklar uchun maxsus CRM tizimi',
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
    <html lang="uz" suppressHydrationWarning>
      <head>
        {nonce ? (
          <Script
            id="webpack-nonce"
            nonce={nonce}
            strategy="beforeInteractive"
          >{`window.__webpack_nonce__ = ${JSON.stringify(nonce)};`}</Script>
        ) : null}
      </head>
      <body suppressHydrationWarning className="min-h-screen bg-background text-foreground font-sans antialiased">
        <NewRelicBrowserAgent />
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <ErrorBoundary>
            <AppToasters />
            {children}
          </ErrorBoundary>
        </ThemeProvider>
      </body>
    </html>
  )
}
