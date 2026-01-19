import { prisma } from "../db"
import { Prisma } from "@prisma/client"

interface SearchResult<T> {
  items: T[]
  total: number
}

interface ContactSearchResult {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  rank: number
}

interface DealSearchResult {
  id: string
  title: string
  valueCents: bigint | null
  currency: string
  rank: number
}

interface TaskSearchResult {
  id: string
  title: string
  dueAt: Date | null
  isDone: boolean
  rank: number
}

interface LeadSearchResult {
  id: string
  title: string | null
  name: string | null
  email: string | null
  rank: number
}

function sanitizeSearchQuery(query: string): string {
  const sanitized = query
    .replace(/[^\w\s\u0400-\u04FF@.-]/g, "")
    .replace(/[:*&|!<>()'"\\]/g, "")
    .trim()
    .slice(0, 100)
  
  const words = sanitized
    .split(/\s+/)
    .filter(word => word.length >= 1 && word.length <= 50)
    .slice(0, 10)
  
  if (words.length === 0) return ""
  
  return words.map(word => `${word}:*`).join(" & ")
}

function sanitizeLikePattern(query: string): string {
  return query
    .replace(/[%_\\]/g, "")
    .slice(0, 100)
}

export async function searchContacts(
  workspaceId: string,
  query: string,
  limit = 10
): Promise<SearchResult<ContactSearchResult>> {
  const searchQuery = sanitizeSearchQuery(query)
  const likePattern = `%${sanitizeLikePattern(query)}%`
  
  if (!searchQuery) {
    return { items: [], total: 0 }
  }

  const safeLimit = Math.min(Math.max(1, limit), 100)

  const results = await prisma.$queryRaw<ContactSearchResult[]>`
    SELECT 
      id,
      name,
      email,
      phone,
      ts_rank(
        setweight(to_tsvector('simple', COALESCE(name, '')), 'A') ||
        setweight(to_tsvector('simple', COALESCE(email, '')), 'B') ||
        setweight(to_tsvector('simple', COALESCE(phone, '')), 'C'),
        to_tsquery('simple', ${searchQuery})
      ) as rank
    FROM "Contact"
    WHERE 
      "workspaceId" = ${workspaceId}
      AND "deletedAt" IS NULL
      AND (
        to_tsvector('simple', COALESCE(name, '') || ' ' || COALESCE(email, '') || ' ' || COALESCE(phone, ''))
        @@ to_tsquery('simple', ${searchQuery})
        OR name ILIKE ${likePattern}
        OR email ILIKE ${likePattern}
        OR phone ILIKE ${likePattern}
      )
    ORDER BY rank DESC
    LIMIT ${safeLimit}
  `

  return {
    items: results.map(r => ({ ...r, rank: Number(r.rank) })),
    total: results.length
  }
}

export async function searchDeals(
  workspaceId: string,
  query: string,
  limit = 10
): Promise<SearchResult<DealSearchResult>> {
  const searchQuery = sanitizeSearchQuery(query)
  const likePattern = `%${sanitizeLikePattern(query)}%`
  
  if (!searchQuery) {
    return { items: [], total: 0 }
  }

  const safeLimit = Math.min(Math.max(1, limit), 100)

  const results = await prisma.$queryRaw<DealSearchResult[]>`
    SELECT 
      id,
      title,
      "valueCents",
      currency,
      ts_rank(
        to_tsvector('simple', COALESCE(title, '')),
        to_tsquery('simple', ${searchQuery})
      ) as rank
    FROM "Deal"
    WHERE 
      "workspaceId" = ${workspaceId}
      AND "deletedAt" IS NULL
      AND (
        to_tsvector('simple', COALESCE(title, ''))
        @@ to_tsquery('simple', ${searchQuery})
        OR title ILIKE ${likePattern}
      )
    ORDER BY rank DESC
    LIMIT ${safeLimit}
  `

  return {
    items: results.map(r => ({ ...r, rank: Number(r.rank) })),
    total: results.length
  }
}

export async function searchTasks(
  workspaceId: string,
  query: string,
  limit = 10
): Promise<SearchResult<TaskSearchResult>> {
  const searchQuery = sanitizeSearchQuery(query)
  const likePattern = `%${sanitizeLikePattern(query)}%`
  
  if (!searchQuery) {
    return { items: [], total: 0 }
  }

  const safeLimit = Math.min(Math.max(1, limit), 100)

  const results = await prisma.$queryRaw<TaskSearchResult[]>`
    SELECT 
      id,
      title,
      "dueAt",
      "isDone",
      ts_rank(
        to_tsvector('simple', COALESCE(title, '')),
        to_tsquery('simple', ${searchQuery})
      ) as rank
    FROM "Task"
    WHERE 
      "workspaceId" = ${workspaceId}
      AND "deletedAt" IS NULL
      AND (
        to_tsvector('simple', COALESCE(title, ''))
        @@ to_tsquery('simple', ${searchQuery})
        OR title ILIKE ${likePattern}
      )
    ORDER BY rank DESC
    LIMIT ${safeLimit}
  `

  return {
    items: results.map(r => ({ ...r, rank: Number(r.rank) })),
    total: results.length
  }
}

export async function searchLeads(
  workspaceId: string,
  query: string,
  limit = 10
): Promise<SearchResult<LeadSearchResult>> {
  const searchQuery = sanitizeSearchQuery(query)
  const likePattern = `%${sanitizeLikePattern(query)}%`
  
  if (!searchQuery) {
    return { items: [], total: 0 }
  }

  const safeLimit = Math.min(Math.max(1, limit), 100)

  const results = await prisma.$queryRaw<LeadSearchResult[]>`
    SELECT 
      id,
      title,
      name,
      email,
      ts_rank(
        setweight(to_tsvector('simple', COALESCE(name, '')), 'A') ||
        setweight(to_tsvector('simple', COALESCE(title, '')), 'B') ||
        setweight(to_tsvector('simple', COALESCE(email, '')), 'C'),
        to_tsquery('simple', ${searchQuery})
      ) as rank
    FROM "Lead"
    WHERE 
      "workspaceId" = ${workspaceId}
      AND "deletedAt" IS NULL
      AND (
        to_tsvector('simple', COALESCE(name, '') || ' ' || COALESCE(title, '') || ' ' || COALESCE(email, ''))
        @@ to_tsquery('simple', ${searchQuery})
        OR name ILIKE ${likePattern}
        OR title ILIKE ${likePattern}
        OR email ILIKE ${likePattern}
      )
    ORDER BY rank DESC
    LIMIT ${safeLimit}
  `

  return {
    items: results.map(r => ({ ...r, rank: Number(r.rank) })),
    total: results.length
  }
}

export interface GlobalSearchResults {
  contacts: ContactSearchResult[]
  deals: DealSearchResult[]
  tasks: TaskSearchResult[]
  leads: LeadSearchResult[]
  navigation: Array<{ id: string; title: string; link: string }>
}

const NAVIGATION_ITEMS = [
  { id: "nav-dashboard", title: "Dashboard", link: "/dashboard" },
  { id: "nav-deals", title: "Bitimlar", link: "/deals" },
  { id: "nav-contacts", title: "Kontaktlar", link: "/contacts" },
  { id: "nav-leads", title: "Leadlar", link: "/leads" },
  { id: "nav-inbox", title: "Inbox", link: "/inbox" },
  { id: "nav-tasks", title: "Vazifalar", link: "/tasks" },
  { id: "nav-settings", title: "Sozlamalar", link: "/settings" },
  { id: "nav-analytics", title: "Analitika", link: "/analytics" },
]

export async function globalSearch(
  workspaceId: string,
  query: string,
  limit = 10
): Promise<GlobalSearchResults> {
  if (!query || query.length < 1) {
    return {
      contacts: [],
      deals: [],
      tasks: [],
      leads: [],
      navigation: [],
    }
  }

  const [contactsResult, dealsResult, tasksResult, leadsResult] = await Promise.all([
    searchContacts(workspaceId, query, limit),
    searchDeals(workspaceId, query, limit),
    searchTasks(workspaceId, query, limit),
    searchLeads(workspaceId, query, limit),
  ])

  const lowerQuery = query.toLowerCase()
  const navigation = NAVIGATION_ITEMS.filter(item =>
    item.title.toLowerCase().includes(lowerQuery)
  )

  return {
    contacts: contactsResult.items,
    deals: dealsResult.items,
    tasks: tasksResult.items,
    leads: leadsResult.items,
    navigation,
  }
}
