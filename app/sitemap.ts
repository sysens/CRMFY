import { MetadataRoute } from 'next'

import { getAppUrlBase } from '@/lib/server/app-url'

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getAppUrlBase('http://localhost:3000')

  return [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 1,
    },
    {
      url: `${baseUrl}/login`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/register`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.8,
    },
  ]
}
