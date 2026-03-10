import type { Metadata, Viewport } from 'next'
import { connection } from 'next/server'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { Providers } from '@/components/Providers'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NewRelicBrowserAgent } from '@/components/NewRelicBrowserAgent'
import ClickSpark from '@/components/ClickSpark'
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
  maximumScale: 1,
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  await connection()

  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning className="min-h-screen bg-background text-foreground font-sans antialiased">
        <NewRelicBrowserAgent />
        <Providers>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
          >
            <ErrorBoundary>
              <AppToasters />
              <ClickSpark sparkColor="#fff" sparkSize={10} sparkRadius={15} sparkCount={8} duration={400}>
                {children}
              </ClickSpark>
            </ErrorBoundary>
          </ThemeProvider>
        </Providers>
      </body>
    </html>
  )
}
