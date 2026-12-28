import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  getLoadTestWorkspaceId,
  isAllowedLoadTestWorkspace,
  isAuthorizedLoadTestRequest,
} from '@/lib/server/load-test-auth'

const SECRET = 'load-test-secret-value'

function headers(values: Record<string, string>) {
  return new Headers(values)
}

describe('load-test auth', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('is disabled unless explicitly enabled', () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('LOAD_TEST_SECRET', SECRET)
    expect(isAuthorizedLoadTestRequest(headers({ 'x-load-test-secret': SECRET }))).toBe(false)
  })

  it('is disabled in production when LOAD_TEST_WORKSPACE_ID is not configured', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('LOAD_TEST_ENABLED', 'true')
    vi.stubEnv('LOAD_TEST_SECRET', SECRET)
    vi.stubEnv('LOAD_TEST_WORKSPACE_ID', '')

    expect(isAuthorizedLoadTestRequest(headers({ 'x-load-test-secret': SECRET }))).toBe(false)
  })

  it('works in production only with the secret and a pinned workspace', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('LOAD_TEST_ENABLED', 'true')
    vi.stubEnv('LOAD_TEST_SECRET', SECRET)
    vi.stubEnv('LOAD_TEST_WORKSPACE_ID', 'ws-load')

    expect(isAuthorizedLoadTestRequest(headers({ 'x-load-test-secret': SECRET }))).toBe(true)
    expect(isAuthorizedLoadTestRequest(headers({ 'x-load-test-secret': 'wrong' }))).toBe(false)
    expect(isAllowedLoadTestWorkspace('ws-load')).toBe(true)
    expect(isAllowedLoadTestWorkspace('ws-other', headers({ 'x-load-test-workspace-id': 'ws-other' }))).toBe(false)
  })

  it('never lets a header choose the workspace in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('LOAD_TEST_WORKSPACE_ID', '')

    const requestHeaders = headers({ 'x-load-test-workspace-id': 'ws-victim' })
    expect(getLoadTestWorkspaceId(requestHeaders)).toBeNull()
    expect(isAllowedLoadTestWorkspace('ws-victim', requestHeaders)).toBe(false)
  })

  it('allows header-selected workspace outside production', () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('LOAD_TEST_WORKSPACE_ID', '')

    const requestHeaders = headers({ 'x-load-test-workspace-id': 'ws-local' })
    expect(isAllowedLoadTestWorkspace('ws-local', requestHeaders)).toBe(true)
    expect(isAllowedLoadTestWorkspace('ws-other', requestHeaders)).toBe(false)
  })
})
