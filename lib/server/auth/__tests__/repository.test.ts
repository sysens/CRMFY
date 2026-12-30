import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { findUserMock, findMembershipMock } = vi.hoisted(() => ({
  findUserMock: vi.fn(),
  findMembershipMock: vi.fn(),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: { findUnique: findUserMock },
    workspaceMember: { findUnique: findMembershipMock },
  },
}))

import { getAuthRepository, resetAuthRepository, setAuthRepository, type IAuthRepository } from '@/lib/server/auth'

const membershipInclude = {
  workspace: true,
  customRole: { select: { id: true, name: true } },
}

describe('auth repository', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  afterEach(() => {
    resetAuthRepository()
  })

  it('loads a user with all memberships', async () => {
    const user = { id: 'user-1', memberships: [{ workspaceId: 'ws-1' }, { workspaceId: 'ws-2' }] }
    findUserMock.mockResolvedValue(user)

    expect(await getAuthRepository().findUserById('user-1')).toBe(user)
    expect(findUserMock).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      include: { memberships: { include: membershipInclude } },
    })
  })

  it.each([
    { name: 'only the requested workspace', workspaceId: 'ws-2', where: { workspaceId: 'ws-2' } },
    { name: 'any single workspace when none is requested', workspaceId: undefined, where: undefined },
    { name: 'any single workspace for an empty id', workspaceId: '', where: undefined },
  ])('loads a user with $name', async ({ workspaceId, where }) => {
    findUserMock.mockResolvedValue(null)

    expect(await getAuthRepository().findUserWithWorkspace('user-1', workspaceId)).toBeNull()
    expect(findUserMock).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      include: { memberships: { where, include: membershipInclude, take: 1 } },
    })
  })

  it('looks a membership up by workspace and user together', async () => {
    const membership = { workspaceId: 'ws-1', userId: 'user-1', role: 'admin' }
    findMembershipMock.mockResolvedValue(membership)

    expect(await getAuthRepository().findMembership('ws-1', 'user-1')).toBe(membership)
    expect(findMembershipMock).toHaveBeenCalledWith({
      where: { workspaceId_userId: { workspaceId: 'ws-1', userId: 'user-1' } },
      include: membershipInclude,
    })
  })

  it('reuses one instance until it is replaced or reset', () => {
    const custom: IAuthRepository = {
      findUserById: vi.fn(),
      findUserWithWorkspace: vi.fn(),
      findMembership: vi.fn(),
    }
    const original = getAuthRepository()
    expect(getAuthRepository()).toBe(original)

    setAuthRepository(custom)
    expect(getAuthRepository()).toBe(custom)

    resetAuthRepository()
    const recreated = getAuthRepository()
    expect(recreated).not.toBe(custom)
    expect(recreated).not.toBe(original)
  })
})
