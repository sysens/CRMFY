import { MetadataRoute } from 'next'

import { getAppUrlBase } from '@/lib/server/app-url'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getAppUrlBase('http://localhost:3000')

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/dashboard',
          '/settings',
          '/admin',
          '/administrator',
          '/inbox',
          '/deals',
          '/contacts',
          '/tasks',
          '/leads',
          '/university',
          '/onboarding',
          '/login',
          '/register',
          '/forgot-password',
          '/reset-password',
          '/setup-password',
          '/monitoring',
          '/webforms',
          '/test-sentry',
          '/sentry-example-page',
          '/docs',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
