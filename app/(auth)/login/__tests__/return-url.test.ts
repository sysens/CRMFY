import { describe, expect, it } from 'vitest'

import { DEFAULT_RETURN_URL } from '../constants'
import { sanitizeReturnUrl } from '../utils/return-url'

describe('sanitizeReturnUrl', () => {
  it.each([
    ['/dashboard', '/dashboard'],
    ['/deals?view=kanban#top', '/deals?view=kanban#top'],
    ['/settings?tab=integrations', '/settings?tab=integrations'],
    ['  /inbox  ', '/inbox'],
  ])('keeps same-origin relative path %s', (input, expected) => {
    expect(sanitizeReturnUrl(input)).toBe(expected)
  })

  it.each([
    [undefined],
    [null],
    [''],
    ['dashboard'],
    ['https://evil.com'],
    ['//evil.com'],
    ['/' + String.fromCharCode(92) + 'evil.com'],
    ['/' + String.fromCharCode(92) + '/evil.com'],
    [String.fromCharCode(92, 92) + 'evil.com'],
    ['/\t/evil.com'],
    ['/\n/evil.com'],
    ['/%09/evil.com'],
    ['/%0a/evil.com'],
    ['/%5Cevil.com'],
    ['/%2F/evil.com'],
    ['/%E0%A4%A'],
    ['javascript:alert(1)'],
    ['/redirect?to=https://evil.com'],
  ])('rejects unsafe value %j', (input) => {
    expect(sanitizeReturnUrl(input as string | null | undefined)).toBe(DEFAULT_RETURN_URL)
  })
})
