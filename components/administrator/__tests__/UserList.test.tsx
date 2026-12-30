import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { UserList } from '../UserList'
import type { User, WorkspaceSummary } from '../types'

const workspace = (id: string, name: string): WorkspaceSummary => ({ id, name, isPaid: false, trialEndsAt: null })

const user = (id: string, isAdmin: boolean, workspaces: WorkspaceSummary[]): User => ({
  id,
  email: `${id}@test.com`,
  name: id,
  isAdmin,
  createdAt: '2026-01-01T00:00:00.000Z',
  memberships: workspaces.map((item) => ({ workspace: item })),
})

describe('UserList', () => {
  it('shows companies without members, counts platform admins and lists users without a company', () => {
    const empty = workspace('ws-empty', "Bo'sh kompaniya")
    const active = workspace('ws-active', 'Faol kompaniya')

    render(
      <UserList
        workspaces={[empty, active]}
        users={[user('platform-admin', true, [active]), user('worker', false, [active]), user('removed', false, [])]}
        onDelete={vi.fn()}
        onTogglePayment={vi.fn()}
      />
    )

    expect(screen.getByText('2 ta workspace')).toBeTruthy()
    expect(screen.getByText('0 foydalanuvchi')).toBeTruthy()
    expect(screen.getByText('2 foydalanuvchi')).toBeTruthy()
    expect(screen.getByText('removed@test.com')).toBeTruthy()

    fireEvent.click(screen.getByText('Faol kompaniya'))
    expect(screen.getByRole('button', { name: "worker foydalanuvchisini o'chirish" })).toBeTruthy()
    expect(screen.queryByRole('button', { name: "platform-admin foydalanuvchisini o'chirish" })).toBeNull()
  })

  it('shows the trial date only for companies on trial and says the label restricts nothing', () => {
    const trialEndsAt = '2026-02-01T00:00:00.000Z'

    render(
      <UserList
        workspaces={[
          { ...workspace('ws-trial', 'Sinov kompaniya'), trialEndsAt },
          { ...workspace('ws-pro', 'Pro kompaniya'), isPaid: true, trialEndsAt },
        ]}
        users={[]}
        onDelete={vi.fn()}
        onTogglePayment={vi.fn()}
      />
    )

    expect(screen.getAllByText(/^Trial:/)).toHaveLength(1)
    expect(screen.getByText(/faqat to'lov belgisi/)).toBeTruthy()
  })

  it('keeps the Pro/Trial button outside the accordion trigger and does not open the company', () => {
    const onTogglePayment = vi.fn().mockResolvedValue(undefined)
    const { container } = render(
      <UserList
        workspaces={[workspace('ws-1', 'Sinov kompaniya')]}
        users={[]}
        onDelete={vi.fn()}
        onTogglePayment={onTogglePayment}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Sinov kompaniya: Pro qilish' }))

    expect(onTogglePayment).toHaveBeenCalledWith('ws-1', false)
    expect(container.querySelector('button button')).toBeNull()
    expect(screen.queryByText('Bu kompaniyada foydalanuvchi qolmagan')).toBeNull()
  })
})
