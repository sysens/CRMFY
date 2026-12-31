import { Prisma } from "@prisma/client"

import type { AuthContext } from "../auth"
import { apostrophesToLikeWildcard, escapeLikePattern, phoneSearchDigits } from "../contact-search"
import { prisma } from "../db"
import { getWorkspaceLeadStageFilterIds } from "../lead-stages"
import { hasPermissionForAuth } from "../permissions"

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
  valueCents: number | null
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
  phone: string | null
  email: string | null
  rank: number
}

export type NavigationItemId =
  | "nav-dashboard"
  | "nav-deals"
  | "nav-contacts"
  | "nav-leads"
  | "nav-inbox"
  | "nav-tasks"
  | "nav-settings"
  | "nav-analytics"

/**
 * `*:view_all` ruxsati bo'lmagan xodim uchun egasi bo'yicha cheklov (userId).
 * undefined/null — cheklov yo'q (view_all bor).
 */
export interface GlobalSearchOwnerScope {
  contacts?: string | null
  deals?: string | null
  tasks?: string | null
  leads?: string | null
}

export interface GlobalSearchScope {
  contacts: boolean
  deals: boolean
  tasks: boolean
  leads: boolean
  navigationIds: readonly NavigationItemId[]
  /** Ro'yxat endpointlari bilan bir xil owner-scope (qarang: buildGlobalSearchOwnerScope) */
  ownerIds?: GlobalSearchOwnerScope
}

/** Joriy foydalanuvchi uchun owner-scope: view_all bo'lmagan resurslarda faqat o'ziniki */
export async function buildGlobalSearchOwnerScope(auth: AuthContext): Promise<GlobalSearchOwnerScope> {
  const [contactsAll, dealsAll, tasksAll, leadsAll] = await Promise.all([
    hasPermissionForAuth(auth, "contacts:view_all"),
    hasPermissionForAuth(auth, "deals:view_all"),
    hasPermissionForAuth(auth, "tasks:view_all"),
    hasPermissionForAuth(auth, "leads:view_all"),
  ])
  const userId = auth.user.id
  return {
    contacts: contactsAll ? null : userId,
    deals: dealsAll ? null : userId,
    tasks: tasksAll ? null : userId,
    leads: leadsAll ? null : userId,
  }
}

// Barcha Unicode harflar (lotin/kirill/turk/o'zbek) — `\w` faqat ASCII edi
const SEARCH_DISALLOWED_PATTERN = new RegExp("[^\\p{L}\\p{M}\\p{N}_\\s@.-]", "gu")

function sanitizeSearchQuery(query: string): string {
  const sanitized = query
    .replace(SEARCH_DISALLOWED_PATTERN, "")
    .replace(/[:*&|!<>()'"\\]/g, "")
    .trim()
    .slice(0, 100)

  const words = sanitized
    .split(/\s+/)
    .filter((word: string) => word.length >= 1 && word.length <= 50)
    .slice(0, 10)

  if (words.length === 0) return ""

  return words.map((word: string) => `${word}:*`).join(" & ")
}

function sanitizeLikePattern(query: string): string {
  return apostrophesToLikeWildcard(escapeLikePattern(query.trim().slice(0, 100)))
}

/**
 * Prefiks qidiruvida ts_rank "Nodir" bilan "Nodirbek"ni teng baholaydi, LIMIT esa aynan yozilganini kesib tashlashi mumkin.
 * Avval to'liq mos nom, keyin so'zlari to'liq mos kelgani turadi; teng qolganlari har safar bir xil tartibda chiqadi.
 */
function bestMatchFirst(query: string, ...columns: Prisma.Sql[]): Prisma.Sql {
  const exact = Prisma.join(columns.map((column) => Prisma.sql`COALESCE(${column}, '') ILIKE ${sanitizeLikePattern(query)}`), " OR ")
  const text = Prisma.join(columns.map((column) => Prisma.sql`COALESCE(${column}, '')`), " || ' ' || ")
  return Prisma.sql`
    (${exact}) DESC,
    (to_tsvector('simple', ${text}) @@ plainto_tsquery('simple', ${query})) DESC,
    rank DESC, ${Prisma.join(columns)}, id`
}

export async function searchContacts(
  workspaceId: string,
  query: string,
  limit = 10,
  ownerId?: string | null
): Promise<SearchResult<ContactSearchResult>> {
  const searchQuery = sanitizeSearchQuery(query)
  const likePattern = `%${sanitizeLikePattern(query)}%`
  const usernamePattern = `%${sanitizeLikePattern(query.trim().replace(/^@(?=.)/, ""))}%`
  const phonePattern = `%${phoneSearchDigits(query) ?? sanitizeLikePattern(query)}%`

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
      ${ownerId ? Prisma.sql`AND "ownerId" = ${ownerId}` : Prisma.empty}
      AND (
        to_tsvector('simple', COALESCE(name, '') || ' ' || COALESCE(email, '') || ' ' || COALESCE(phone, ''))
        @@ to_tsquery('simple', ${searchQuery})
        OR name ILIKE ${likePattern}
        OR email ILIKE ${likePattern}
        OR phone ILIKE ${phonePattern}
        OR EXISTS (
          SELECT 1 FROM "ContactIdentity" ci
          WHERE ci."workspaceId" = "Contact"."workspaceId"
            AND ci."contactId" = "Contact"."id"
            AND (
              ci."phone" ILIKE ${phonePattern}
              OR ci."username" ILIKE ${usernamePattern}
              OR ci."externalId" ILIKE ${likePattern}
            )
        )
      )
    ORDER BY ${bestMatchFirst(query, Prisma.sql`name`)}
    LIMIT ${safeLimit}
  `

  return {
    items: results.map((result: ContactSearchResult) => ({ ...result, rank: Number(result.rank) })),
    total: results.length
  }
}

export async function searchDeals(
  workspaceId: string,
  query: string,
  limit = 10,
  ownerId?: string | null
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
      ${ownerId ? Prisma.sql`AND "ownerId" = ${ownerId}` : Prisma.empty}
      AND (
        to_tsvector('simple', COALESCE(title, ''))
        @@ to_tsquery('simple', ${searchQuery})
        OR title ILIKE ${likePattern}
      )
    ORDER BY ${bestMatchFirst(query, Prisma.sql`title`)}
    LIMIT ${safeLimit}
  `

  return {
    items: results.map((result: DealSearchResult) => ({
      ...result,
      valueCents: result.valueCents === null ? null : Number(result.valueCents),
      rank: Number(result.rank),
    })),
    total: results.length
  }
}

export async function searchTasks(
  workspaceId: string,
  query: string,
  limit = 10,
  ownerId?: string | null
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
    FROM "Task" t
    WHERE
      "workspaceId" = ${workspaceId}
      AND "deletedAt" IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM "Lead" l
        WHERE t."dealId" IS NULL AND l."id" = t."leadId" AND l."deletedAt" IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM "Contact" c
        WHERE t."dealId" IS NULL AND t."leadId" IS NULL AND c."id" = t."contactId" AND c."deletedAt" IS NOT NULL
      )
      ${ownerId
        ? Prisma.sql`AND (t."ownerId" = ${ownerId} OR EXISTS (
            SELECT 1 FROM "_TaskAssignees" ta WHERE ta."A" = t."id" AND ta."B" = ${ownerId}
          ))`
        : Prisma.empty}
      AND (
        to_tsvector('simple', COALESCE(title, ''))
        @@ to_tsquery('simple', ${searchQuery})
        OR title ILIKE ${likePattern}
      )
    ORDER BY ${bestMatchFirst(query, Prisma.sql`title`)}
    LIMIT ${safeLimit}
  `

  return {
    items: results.map((result: TaskSearchResult) => ({ ...result, rank: Number(result.rank) })),
    total: results.length
  }
}

export async function searchLeads(
  workspaceId: string,
  query: string,
  limit = 10,
  ownerId?: string | null
): Promise<SearchResult<LeadSearchResult>> {
  const searchQuery = sanitizeSearchQuery(query)
  const likePattern = `%${sanitizeLikePattern(query)}%`
  const phonePattern = `%${phoneSearchDigits(query) ?? sanitizeLikePattern(query)}%`

  if (!searchQuery) {
    return { items: [], total: 0 }
  }

  const safeLimit = Math.min(Math.max(1, limit), 100)

  const results = await prisma.$queryRaw<LeadSearchResult[]>`
    SELECT
      id,
      title,
      name,
      phone,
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
      ${ownerId
        ? Prisma.sql`AND ("ownerId" = ${ownerId} OR ("ownerId" IS NULL AND status NOT IN (${Prisma.join(
            getWorkspaceLeadStageFilterIds(workspaceId, "UNASSIGNED")
          )})))`
        : Prisma.empty}
      AND (
        to_tsvector('simple', COALESCE(name, '') || ' ' || COALESCE(title, '') || ' ' || COALESCE(email, ''))
        @@ to_tsquery('simple', ${searchQuery})
        OR name ILIKE ${likePattern}
        OR title ILIKE ${likePattern}
        OR email ILIKE ${likePattern}
        OR phone ILIKE ${phonePattern}
      )
    ORDER BY ${bestMatchFirst(query, Prisma.sql`name`, Prisma.sql`title`)}
    LIMIT ${safeLimit}
  `

  return {
    items: results.map((result: LeadSearchResult) => ({ ...result, rank: Number(result.rank) })),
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

const NAVIGATION_ITEMS: ReadonlyArray<{ id: NavigationItemId; title: string; link: string }> = [
  { id: "nav-dashboard", title: "Ish stoli", link: "/dashboard" },
  { id: "nav-deals", title: "Bitimlar", link: "/deals" },
  { id: "nav-contacts", title: "Mijozlar", link: "/contacts" },
  { id: "nav-leads", title: "Lidlar", link: "/leads" },
  { id: "nav-inbox", title: "Xabarlar", link: "/inbox" },
  { id: "nav-tasks", title: "Vazifalar", link: "/tasks" },
  { id: "nav-settings", title: "Sozlamalar", link: "/settings" },
  { id: "nav-analytics", title: "Analitika", link: "/analytics" },
]

export async function globalSearch(
  workspaceId: string,
  query: string,
  limit = 10,
  scope?: GlobalSearchScope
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

  const resolvedScope: GlobalSearchScope = scope ?? {
    contacts: true,
    deals: true,
    tasks: true,
    leads: true,
    navigationIds: NAVIGATION_ITEMS.map((item: (typeof NAVIGATION_ITEMS)[number]) => item.id),
  }

  const ownerIds = resolvedScope.ownerIds ?? {}
  const [contactsResult, dealsResult, tasksResult, leadsResult] = await Promise.all([
    resolvedScope.contacts
      ? searchContacts(workspaceId, query, limit, ownerIds.contacts)
      : Promise.resolve({ items: [], total: 0 }),
    resolvedScope.deals
      ? searchDeals(workspaceId, query, limit, ownerIds.deals)
      : Promise.resolve({ items: [], total: 0 }),
    resolvedScope.tasks
      ? searchTasks(workspaceId, query, limit, ownerIds.tasks)
      : Promise.resolve({ items: [], total: 0 }),
    resolvedScope.leads
      ? searchLeads(workspaceId, query, limit, ownerIds.leads)
      : Promise.resolve({ items: [], total: 0 }),
  ])

  const lowerQuery = query.toLowerCase()
  const allowedNavigationIds = new Set<NavigationItemId>(resolvedScope.navigationIds)
  const navigation = NAVIGATION_ITEMS.filter((item: (typeof NAVIGATION_ITEMS)[number]) =>
    allowedNavigationIds.has(item.id) &&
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
