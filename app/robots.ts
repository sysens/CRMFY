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
          '/dashboard/',
          '/settings/',
          '/admin/',
          '/inbox/',
          '/deals/',
          '/contacts/',
          '/tasks/',
          '/leads/',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
