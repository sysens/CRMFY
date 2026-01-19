import { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.APP_URL || 'http://localhost:3000'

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
