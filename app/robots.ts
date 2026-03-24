import { MetadataRoute } from 'next'

import { getAppUrlBase } from '@/lib/server/app-url'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getAppUrlBase('http://localhost:3000')

  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/'] }],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
