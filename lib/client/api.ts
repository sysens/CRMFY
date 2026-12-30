import type {
  Contact,
  ContactsListResponse,
  Deal,
  DealsListResponse,
  Lead,
  LeadsListResponse,
  Task,
  TasksListResponse,
  Conversation,
  ConversationsListResponse,
  MeResponse,
  DashboardStats,
  SearchResults,
  UnreadCountResponse,
  Pipeline,
  Note,
} from "@/lib/types/api"
import { fetchWithNetworkError } from "@/lib/client/error-handling"
import { redirectIfSessionExpired } from "@/lib/client/session-expired"
import { t } from "@/lib/i18n"
import { apiErrorText } from "@/lib/shared/api-error-text"

type ApiErrorBody = {
  error?: string
  code?: string
  issues?: Record<string, string[]>
  [key: string]: unknown
}

class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public issues?: Record<string, string[]>,
    public retryAfter?: number,
    /** Server xato kodi, masalan "MODULE_DISABLED", "CONTACT_EXISTS" */
    public code?: string,
    /** To'liq xato javobi (masalan `existingId` kabi qo'shimcha maydonlar uchun) */
    public body?: ApiErrorBody
  ) {
    super(message)
    this.name = "ApiError"
  }
}

/** Ruxsat yoki sessiya xatosida aniq sabab, qolgan xatolarda sahifaning o'z matni */
export function getAccessErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError && (error.status === 401 || error.status === 403) ? error.message : fallback
}

let csrfToken: string | null = null
let csrfFetchPromise: Promise<string | null> | null = null

async function fetchCsrfToken(): Promise<string | null> {
  if (csrfFetchPromise) {
    return csrfFetchPromise
  }

  csrfFetchPromise = fetch("/api/auth/csrf", {
    method: "GET",
    credentials: "include",
  })
    .then(async (res) => {
      if (!res.ok) {
        throw new Error("Failed to fetch CSRF token")
      }
      const data = await res.json()
      csrfToken = data.csrfToken
      return csrfToken
    })
    .catch(() => {
      return null
    })
    .finally(() => {
      csrfFetchPromise = null
    })

  return csrfFetchPromise
}

async function getCsrfToken(): Promise<string | null> {
  if (csrfToken) {
    return csrfToken
  }
  return fetchCsrfToken()
}

export async function getAuthToken(): Promise<string | null> {
  return getCsrfToken()
}

export function clearCsrfToken(): void {
  csrfToken = null
}

const MUTATING_METHODS = ["POST", "PUT", "PATCH", "DELETE"]

function parseRetryAfterSeconds(value: string | null | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value, 10)
  if (Number.isFinite(parsed) && parsed > 0) return parsed
  return undefined
}

function getFallbackErrorMessage(status: number): string {
  if (status === 401) return t("auth.sessionExpired")
  return t(status === 403 ? "errors.forbidden" : "errors.serverError")
}

async function readErrorBody(res: Response): Promise<ApiErrorBody> {
  return ((await res.json().catch(() => null)) ?? {}) as ApiErrorBody
}

async function request<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const method = options.method?.toUpperCase() || "GET"
  const bodyIsFormData = typeof FormData !== "undefined" && options.body instanceof FormData
  const headers = new Headers(options.headers)

  if (!bodyIsFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }

  if (MUTATING_METHODS.includes(method) && !headers.has("x-csrf-token")) {
    const token = await getCsrfToken()
    if (token) {
      headers.set("x-csrf-token", token)
    }
  }

  let res = await fetchWithNetworkError(url, {
    ...options,
    credentials: "include",
    headers,
  })
  let errorData = res.ok ? null : await readErrorBody(res)

  if (res.status === 403 && errorData?.error?.toLowerCase().includes("csrf")) {
    csrfToken = null
    const newToken = await fetchCsrfToken()
    if (newToken) {
      headers.set("x-csrf-token", newToken)
    }

    res = await fetchWithNetworkError(url, {
      ...options,
      credentials: "include",
      headers,
    })
    errorData = res.ok ? null : await readErrorBody(res)
  }

  if (errorData) {
    if (res.status === 401) void redirectIfSessionExpired()

    // Sababni chaqiruvchi ko'rsatadi: bu yerda ham toast chiqarilsa, bitta xato ikki marta ko'rinadi
    throw new ApiError(
      errorData.error ? apiErrorText(errorData.error, res.status) : getFallbackErrorMessage(res.status),
      res.status,
      errorData.issues,
      parseRetryAfterSeconds(res.headers.get("retry-after")),
      errorData.code,
      errorData
    )
  }

  return res.json()
}

export const api = {
  me: {
    get: () => request<MeResponse>("/api/me"),
  },

  contacts: {
    list: (params?: { page?: number; limit?: number; search?: string; ownerId?: string }) => {
      const searchParams = new URLSearchParams()
      if (params?.page) searchParams.set("page", String(params.page))
      if (params?.limit) searchParams.set("limit", String(params.limit))
      if (params?.search) searchParams.set("search", params.search)
      if (params?.ownerId) searchParams.set("ownerId", params.ownerId)
      return request<ContactsListResponse>(`/api/contacts?${searchParams}`)
    },
    get: (id: string) => request<Contact>(`/api/contacts/${id}`),
    create: (data: Partial<Contact>) => 
      request<Contact>("/api/contacts", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Contact>) =>
      request<Contact>(`/api/contacts/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    delete: (id: string) =>
      request<{ success: boolean }>(`/api/contacts/${id}`, { method: "DELETE" }),
  },

  deals: {
    list: (params?: { page?: number; limit?: number; pipelineId?: string; stageId?: string; status?: string }) => {
      const searchParams = new URLSearchParams()
      if (params?.page) searchParams.set("page", String(params.page))
      if (params?.limit) searchParams.set("limit", String(params.limit))
      if (params?.pipelineId) searchParams.set("pipelineId", params.pipelineId)
      if (params?.stageId) searchParams.set("stageId", params.stageId)
      if (params?.status) searchParams.set("status", params.status)
      return request<DealsListResponse>(`/api/deals?${searchParams}`)
    },
    get: (id: string) => request<Deal>(`/api/deals/${id}`),
    create: (data: import("@/lib/validations/schemas").DealCreateInput) =>
      request<Deal>("/api/deals", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Deal>) =>
      request<Deal>(`/api/deals/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    delete: (id: string) =>
      request<{ success: boolean }>(`/api/deals/${id}`, { method: "DELETE" }),
    moveStage: (id: string, stageId: string) =>
      request<Deal>(`/api/deals/${id}/move-stage`, { method: "POST", body: JSON.stringify({ stageId }) }),
    kanban: (pipelineId?: string) => {
      const url = pipelineId ? `/api/deals/kanban?pipelineId=${pipelineId}` : "/api/deals/kanban"
      return request<Record<string, Deal[]>>(url)
    },
  },

  leads: {
    list: (params?: { page?: number; limit?: number; status?: string; ownerId?: string }) => {
      const searchParams = new URLSearchParams()
      if (params?.page) searchParams.set("page", String(params.page))
      if (params?.limit) searchParams.set("limit", String(params.limit))
      if (params?.status) searchParams.set("status", params.status)
      if (params?.ownerId) searchParams.set("ownerId", params.ownerId)
      return request<LeadsListResponse>(`/api/leads?${searchParams}`)
    },
    get: (id: string) => request<Lead>(`/api/leads/${id}`),
    create: (data: Partial<Lead>) =>
      request<Lead>("/api/leads", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Lead>) =>
      request<Lead>(`/api/leads/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    delete: (id: string) =>
      request<{ success: boolean }>(`/api/leads/${id}`, { method: "DELETE" }),
    convert: (id: string, data: { createContact?: boolean; createDeal?: boolean; pipelineId?: string }) =>
      request<{ contact?: Contact; deal?: Deal }>(`/api/leads/${id}/convert`, { method: "POST", body: JSON.stringify(data) }),
  },

  tasks: {
    list: (params?: { preset?: string; includeDone?: boolean; contactId?: string; dealId?: string; leadId?: string; ownerId?: string }) => {
      const searchParams = new URLSearchParams()
      if (params?.preset) searchParams.set("preset", params.preset)
      if (params?.includeDone) searchParams.set("includeDone", "true")
      if (params?.contactId) searchParams.set("contactId", params.contactId)
      if (params?.dealId) searchParams.set("dealId", params.dealId)
      if (params?.leadId) searchParams.set("leadId", params.leadId)
      if (params?.ownerId) searchParams.set("ownerId", params.ownerId)
      return request<TasksListResponse>(`/api/tasks?${searchParams}`)
    },
    get: (id: string) => request<Task>(`/api/tasks/${id}`),
    create: (data: Partial<Task>) =>
      request<Task>("/api/tasks", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Task>) =>
      request<Task>(`/api/tasks/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    delete: (id: string) =>
      request<{ success: boolean }>(`/api/tasks/${id}`, { method: "DELETE" }),
    complete: (id: string, isDone: boolean) =>
      request<Task>(`/api/tasks/${id}/complete`, { method: "POST", body: JSON.stringify({ done: isDone }) }),
  },

  inbox: {
    conversations: (params?: { page?: number; limit?: number; status?: string }) => {
      const searchParams = new URLSearchParams()
      if (params?.page) searchParams.set("page", String(params.page))
      if (params?.limit) searchParams.set("limit", String(params.limit))
      if (params?.status) searchParams.set("status", params.status)
      return request<ConversationsListResponse>(`/api/inbox/conversations?${searchParams}`)
    },
    conversation: (id: string) => request<Conversation>(`/api/inbox/conversations/${id}`),
    messages: (conversationId: string) =>
      request<{ messages: Conversation["messages"] }>(`/api/inbox/conversations/${conversationId}/messages`),
    sendMessage: (conversationId: string, text: string) =>
      request<{ message: Conversation["messages"] }>(`/api/inbox/conversations/${conversationId}/messages`, {
        method: "POST",
        body: JSON.stringify({ text }),
      }),
    unreadCount: () => request<UnreadCountResponse>("/api/inbox/unread-count"),
  },

  pipelines: {
    list: () => request<Pipeline[]>("/api/pipelines"),
    get: (id: string) => request<Pipeline>(`/api/pipelines/${id}`),
    create: (data: Partial<Pipeline>) =>
      request<Pipeline>("/api/pipelines", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Pipeline>) =>
      request<Pipeline>(`/api/pipelines/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    delete: (id: string) =>
      request<{ success: boolean }>(`/api/pipelines/${id}`, { method: "DELETE" }),
  },

  notes: {
    create: (entityType: string, entityId: string, content: string) =>
      request<Note>(`/api/${entityType}s/${entityId}/notes`, { method: "POST", body: JSON.stringify({ content }) }),
  },

  dashboard: {
    stats: () => request<DashboardStats>("/api/dashboard/stats"),
  },

  search: {
    global: (query: string, limit?: number) => {
      const searchParams = new URLSearchParams({ q: query })
      if (limit) searchParams.set("limit", String(limit))
      return request<{ results: SearchResults }>(`/api/search?${searchParams}`)
    },
  },

  upload: {
    file: async (file: File): Promise<{ url: string }> => {
      const formData = new FormData()
      formData.append("file", file)
      return request<{ url: string }>("/api/upload", {
        method: "POST",
        body: formData,
      })
    },
  },

  csrf: {
    refresh: () => fetchCsrfToken(),
  },

  // Utility methods
  request: <T>(url: string, options?: RequestInit) => request<T>(url, options),
  getAuthToken: () => getAuthToken(),
}

export { ApiError }
export type { MeResponse, Contact, Deal, Lead, Task, Conversation, Pipeline, DashboardStats, SearchResults }
