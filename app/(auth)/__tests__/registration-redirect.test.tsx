import { expect, it, vi } from 'vitest'

const { getAuthBySessionId } = vi.hoisted(() => ({ getAuthBySessionId: vi.fn() }))

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`)
  },
}))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: 'sid' }) }),
  headers: async () => new Headers(),
}))
vi.mock('@/lib/server/auth', () => ({ SESSION_COOKIE_NAME: 'sid', getAuthBySessionId }))
vi.mock('@/lib/server/auth/request-context', () => ({ extractRequestContext: () => null }))
vi.mock('@/lib/server/permissions', () => ({ hasResourceActionForAuth: vi.fn() }))
vi.mock('@/lib/server/workspace-settings', () => ({ isWorkspaceModuleEnabled: vi.fn() }))
vi.mock('@/components/Providers', () => ({ Providers: () => null }))
vi.mock('@/components/layout/DashboardShell', () => ({ DashboardShell: () => null }))
vi.mock('@/app/onboarding/workspace/WorkspaceForm', () => ({ default: () => null }))

import DashboardLayout from '../../(dashboard)/layout'
import OnboardingWorkspacePage from '../../onboarding/workspace/page'

const pages = new Map<string, () => Promise<unknown>>([
  ['/dashboard', () => DashboardLayout({ children: null })],
  ['/onboarding/workspace', () => OnboardingWorkspacePage()],
])

/** Redirect'larni brauzer kabi kuzatadi; aylanib qolsa ro'yxat beshta manzilgacha uzayadi */
async function follow(path: string): Promise<string[]> {
  const visited = [path]
  while (visited.length < 5) {
    try {
      await pages.get(visited[visited.length - 1])?.()
      return visited
    } catch (error) {
      const target = /^REDIRECT (.+)$/.exec((error as Error).message)?.[1]
      if (!target) throw error
      visited.push(target)
    }
  }
  return visited
}

const user = { id: 'u1', email: 'a@crmfy.test', name: 'A', isAdmin: false }

it.each([
  ["yangi hisob dashboard'da qoladi", { user, workspace: { id: 'w1', name: 'W' }, membership: { workspaceId: 'w1' } }, ['/dashboard']],
  ["ish maydoni yo'q hisob onboarding'da qoladi", { user, workspace: null, membership: null }, ['/dashboard', '/onboarding/workspace']],
  ["sessiya yo'q bo'lsa login ochiladi", null, ['/dashboard', '/login']],
])("ro'yxatdan o'tgandan keyin aylanib qolmaydi: %s", async (_name, auth, expected) => {
  getAuthBySessionId.mockResolvedValue(auth)
  expect(await follow('/dashboard')).toEqual(expected)
})
