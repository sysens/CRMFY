import type { Metadata, Viewport } from 'next'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { Providers } from '@/components/Providers'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NewRelicBrowserAgent } from '@/components/NewRelicBrowserAgent'

export const metadata: Metadata = {
  title: {
    default: 'EduCRM - Ta\'lim Agentliklari uchun CRM',
    template: '%s | EduCRM'
  },
  description: 'Chet elga o\'qishga yuboruvchi agentliklar uchun maxsus CRM. Talabalar, universitetlar, arizalar va to\'lovlarni bir joydan boshqaring.',
  keywords: ['EduCRM', 'ta\'lim agentlik', 'study abroad', 'talaba CRM', 'universitet', 'ariza boshqaruv', 'o\'qishga yuborish'],
  authors: [{ name: 'CyberAcademy' }],
  creator: 'CyberAcademy',
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    type: 'website',
    locale: 'uz_UZ',
    siteName: 'EduCRM',
    title: 'EduCRM - Ta\'lim Agentliklari uchun CRM',
    description: 'Chet elga o\'qishga yuboruvchi agentliklar uchun maxsus CRM tizimi',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'EduCRM',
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
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
          >
            <ErrorBoundary>
              {children}
            </ErrorBoundary>
          </ThemeProvider>
        </Providers>
      </body>
    </html>
  )
}

