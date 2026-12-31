import { useCallback, useMemo } from 'react'
import useSWR from 'swr'

import type { Template } from '@/lib/types/inbox'

interface InboxTemplatesResponse {
  templates?: Template[]
}

async function inboxTemplatesFetcher(url: string): Promise<InboxTemplatesResponse> {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (!res.ok) {
    throw new Error('Failed to fetch templates')
  }
  return res.json() as Promise<InboxTemplatesResponse>
}

/** "/salom" yozib Enter bosilganda aynan shu qisqartma tanlansin: aniq qisqartma, shu bilan boshlanadigani, keyin matn mosligi */
export function searchTemplates(templates: Template[], query: string): Template[] {
  if (!query.startsWith('/')) return []

  const searchQuery = query.slice(1).toLowerCase()
  if (!searchQuery) return templates

  const rank = (item: Template) => {
    const shortcut = item.shortcut?.toLowerCase().replace(/^\//, '')
    if (shortcut === searchQuery) return 0
    return shortcut?.startsWith(searchQuery) ? 1 : 2
  }

  return templates
    .filter(
      (item) =>
        item.name.toLowerCase().includes(searchQuery) ||
        item.body.toLowerCase().includes(searchQuery) ||
        (item.shortcut && item.shortcut.toLowerCase().includes(searchQuery))
    )
    .sort((a, b) => rank(a) - rank(b))
}

export function useInboxTemplates() {
  const { data, mutate } = useSWR<InboxTemplatesResponse>('/api/inbox-templates', inboxTemplatesFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 10_000,
  })

  const templates = useMemo(() => data?.templates ?? [], [data?.templates])

  const fetchTemplates = useCallback(() => {
    void mutate()
  }, [mutate])

  const filterTemplates = useCallback((query: string) => searchTemplates(templates, query), [templates])

  return {
    templates,
    fetchTemplates,
    filterTemplates,
  }
}
