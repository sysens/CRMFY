import type { Metadata, Viewport } from 'next'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { Providers } from '@/components/Providers'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NewRelicBrowserAgent } from '@/components/NewRelicBrowserAgent'
import ClickSpark from '@/components/ClickSpark'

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

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body suppressHydrationWarning>
        <NewRelicBrowserAgent />
        <Providers>
          <ThemeProvider
            attribute="class"
            defaultTheme="dark"
            enableSystem
            disableTransitionOnChange
          >
            <ErrorBoundary>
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

