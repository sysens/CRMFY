import useSWR from 'swr'
import { User } from '../types'

interface UsersResponse {
  users: User[]
  smtpConfigured: boolean
}

const fetcher = async (url: string): Promise<UsersResponse> => {
  const res = await fetch(url)
  if (res.status === 401) {
    throw new Error('Unauthorized')
  }
  if (!res.ok) {
    throw new Error('Failed to fetch users')
  }
  return res.json()
}

export function useUsers() {
  const { data, error, mutate, isLoading } = useSWR<UsersResponse>(
    '/api/admin/workspaces',
    fetcher,
    {
      revalidateOnFocus: false,
      dedupingInterval: 60000, // 1 minute
      shouldRetryOnError: true,
      errorRetryCount: 3,
      errorRetryInterval: 5000,
    }
  )

  return {
    users: data?.users || [],
    smtpConfigured: data?.smtpConfigured ?? true,
    isLoading,
    isError: error,
    errorMessage: error instanceof Error ? error.message : null,
    isUnauthorized: error?.message === 'Unauthorized',
    mutate,
  }
}
