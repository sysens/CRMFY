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
import { t } from "@/lib/i18n"
import { toast } from "sonner"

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

const RESOURCE_LABELS: Record<string, string> = {
  settings: "sozlamalar",
  pipelines: "voronkalar",
  deal_stages: "bitim bosqichlari",
  lead_stages: "lid bosqichlari",
  stages: "bosqichlar",
  deals: "bitimlar",
  contacts: "kontaktlar",
  leads: "lidlar",
  inbox: "xabarlar",
  analytics: "analitika",
  members: "xodimlar",
  workflows: "workflowlar",
  reports: "hisobotlar",
  universities: "universitetlar",
  applications: "arizalar",
  automations: "avtomatizatsiyalar",
  tasks: "vazifalar",
}

const ACTION_LABELS: Record<string, string> = {
  view: "ko'rish",
  view_all: "barchasini ko'rish",
  create: "yaratish",
  edit: "tahrirlash",
  delete: "o'chirish",
  export: "eksport qilish",
}

function parseRetryAfterSeconds(value: string | null | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value, 10)
  if (Number.isFinite(parsed) && parsed > 0) return parsed
  return undefined
}

function normalizePermissionMessage(message: string | undefined, status: number): string | undefined {
  if (!message) return message

  const trimmed = message.trim()
  const missingPermissionMatch = /missing permission:?\s*([a-z_]+):([a-z_]+)/i.exec(trimmed)
  if (missingPermissionMatch) {
    const resourceKey = missingPermissionMatch[1].toLowerCase()
    const actionKey = missingPermissionMatch[2].toLowerCase()
    const resource = RESOURCE_LABELS[resourceKey] ?? resourceKey
    const action = ACTION_LABELS[actionKey] ?? actionKey
    return `Sizda ${resource} bo'limini ${action} huquqi yo'q.`
  }

  if (status === 403 || /forbidden/i.test(trimmed) || /permission/i.test(trimmed)) {
    return "Sizda bu amalni bajarish huquqi yo'q."
  }

  return message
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

  const res = await fetch(url, {
    ...options,
    credentials: "include",
    headers,
  })

  const retryAfter = parseRetryAfterSeconds(res.headers.get("retry-after"))

  if (res.status === 403) {
    const errorData = (await res.json().catch(() => ({}))) as ApiErrorBody
    const normalizedError = normalizePermissionMessage(errorData.error, res.status)
    if (errorData.error?.toLowerCase().includes("csrf")) {
      csrfToken = null
      const newToken = await fetchCsrfToken()
      if (newToken) {
        headers.set("x-csrf-token", newToken)
      }
      
      const retryRes = await fetch(url, {
        ...options,
        credentials: "include",
        headers,
      })
      
      if (!retryRes.ok) {
        const retryError = (await retryRes.json().catch(() => ({}))) as ApiErrorBody
        const normalizedRetryError = normalizePermissionMessage(retryError.error, retryRes.status)
        if (retryRes.status === 401 || retryRes.status === 403) {
          toast.warning(normalizedRetryError || t("errors.forbidden"))
        }
        throw new ApiError(
          normalizedRetryError || t("errors.serverError"),
          retryRes.status,
          retryError.issues,
          parseRetryAfterSeconds(retryRes.headers.get("retry-after")),
          retryError.code,
          retryError
        )
      }
      
      return retryRes.json()
    }
    toast.warning(normalizedError || t("errors.forbidden"))
    throw new ApiError(
      normalizedError || t("errors.forbidden"),
      res.status,
      errorData.issues,
      retryAfter,
      errorData.code,
      errorData
    )
  }

  if (!res.ok) {
    const errorData = (await res.json().catch(() => ({}))) as ApiErrorBody
    const normalizedError = normalizePermissionMessage(errorData.error, res.status)
    if (res.status === 401 || res.status === 403) {
      toast.warning(normalizedError || t("errors.forbidden"))
    }
    throw new ApiError(
      normalizedError || t("errors.serverError"),
      res.status,
      errorData.issues,
      retryAfter,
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
    file: async (file: File, entityType?: string, entityId?: string): Promise<{ url: string; processing?: boolean }> => {
      const formData = new FormData()
      formData.append("file", file)
      if (entityType) formData.append("entityType", entityType)
      if (entityId) formData.append("entityId", entityId)
      return request<{ url: string; processing?: boolean }>("/api/upload", {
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
