"use client"

import { useState, useCallback, useEffect, useRef } from "react"
import { t } from "@/lib/i18n"
import { api } from "@/lib/client/api"

interface FetchState<T> {
  data: T | null
  isLoading: boolean
  error: string | null
  isValidating: boolean
}

interface UseFetchOptions<T> {
  initialData?: T
  revalidateOnFocus?: boolean
  revalidateOnMount?: boolean
  dedupingInterval?: number
  onSuccess?: (data: T) => void
  onError?: (error: string) => void
}

const cache = new Map<string, { data: unknown; timestamp: number }>()
const CACHE_DURATION = 5000

export function useFetch<T>(
  url: string | null,
  options: UseFetchOptions<T> = {}
): FetchState<T> & { mutate: (data?: T) => Promise<void>; refetch: () => Promise<void> } {
  const {
    initialData,
    revalidateOnFocus = true,
    revalidateOnMount = true,
    dedupingInterval = 2000,
    onSuccess,
    onError,
  } = options

  const [state, setState] = useState<FetchState<T>>({
    data: initialData ?? null,
    isLoading: !initialData && !!url,
    error: null,
    isValidating: false,
  })

  const lastFetchTime = useRef<number>(0)
  const abortControllerRef = useRef<AbortController | null>(null)

  const fetchData = useCallback(async (isRevalidation = false) => {
    if (!url) return

    const now = Date.now()
    if (now - lastFetchTime.current < dedupingInterval) {
      return
    }

    const cached = cache.get(url)
    if (cached && now - cached.timestamp < CACHE_DURATION && !isRevalidation) {
      setState(prev => ({ ...prev, data: cached.data as T, isLoading: false }))
      return
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
    abortControllerRef.current = new AbortController()

    setState(prev => ({
      ...prev,
      isLoading: !prev.data,
      isValidating: !!prev.data,
      error: null,
    }))

    lastFetchTime.current = now

    try {
      const res = await fetch(url, {
        signal: abortControllerRef.current.signal,
        credentials: "include",
      })

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.error || t("errors.serverError"))
      }

      const data = await res.json()
      cache.set(url, { data, timestamp: Date.now() })
      
      setState({
        data,
        isLoading: false,
        isValidating: false,
        error: null,
      })

      onSuccess?.(data)
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return
      }
      
      const errorMessage = err instanceof Error ? err.message : t("errors.unknownError")
      setState(prev => ({
        ...prev,
        isLoading: false,
        isValidating: false,
        error: errorMessage,
      }))

      onError?.(errorMessage)
    }
  }, [url, dedupingInterval, onSuccess, onError])

  const mutate = useCallback(async (newData?: T) => {
    if (newData !== undefined) {
      setState(prev => ({ ...prev, data: newData }))
      if (url) {
        cache.set(url, { data: newData, timestamp: Date.now() })
      }
    } else {
      await fetchData(true)
    }
  }, [url, fetchData])

  const refetch = useCallback(async () => {
    lastFetchTime.current = 0
    await fetchData(true)
  }, [fetchData])

  useEffect(() => {
    if (revalidateOnMount && url) {
      fetchData()
    }
  }, [url, revalidateOnMount, fetchData])

  useEffect(() => {
    if (!revalidateOnFocus || !url) return

    const handleFocus = () => {
      const now = Date.now()
      if (now - lastFetchTime.current > CACHE_DURATION) {
        fetchData(true)
      }
    }

    window.addEventListener("focus", handleFocus)
    return () => window.removeEventListener("focus", handleFocus)
  }, [url, revalidateOnFocus, fetchData])

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [])

  return { ...state, mutate, refetch }
}

interface MutationState<T> {
  data: T | null
  isLoading: boolean
  error: string | null
}

interface UseMutationOptions<T, V> {
  onSuccess?: (data: T, variables: V) => void
  onError?: (error: string, variables: V) => void
  onSettled?: (data: T | null, error: string | null, variables: V) => void
}

export function useMutation<T, V = unknown>(
  mutationFn: (variables: V) => Promise<T>,
  options: UseMutationOptions<T, V> = {}
): MutationState<T> & { mutate: (variables: V) => Promise<T | null>; reset: () => void } {
  const { onSuccess, onError, onSettled } = options

  const [state, setState] = useState<MutationState<T>>({
    data: null,
    isLoading: false,
    error: null,
  })

  const mutate = useCallback(async (variables: V): Promise<T | null> => {
    setState({ data: null, isLoading: true, error: null })

    try {
      const data = await mutationFn(variables)
      setState({ data, isLoading: false, error: null })
      onSuccess?.(data, variables)
      onSettled?.(data, null, variables)
      return data
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t("errors.unknownError")
      setState({ data: null, isLoading: false, error: errorMessage })
      onError?.(errorMessage, variables)
      onSettled?.(null, errorMessage, variables)
      return null
    }
  }, [mutationFn, onSuccess, onError, onSettled])

  const reset = useCallback(() => {
    setState({ data: null, isLoading: false, error: null })
  }, [])

  return { ...state, mutate, reset }
}

const MUTATING_METHODS = ["POST", "PUT", "PATCH", "DELETE"]

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase()
  const useApi = MUTATING_METHODS.includes(method)

  if (useApi) {
    return api.request<T>(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers as Record<string, string>),
      },
    })
  }

  const res = await fetch(url, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers as Record<string, string>),
    },
  })

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))
    throw new Error(errorData.error || t("errors.serverError"))
  }

  return res.json()
}
