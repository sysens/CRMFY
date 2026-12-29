import { describe, expect, it } from 'vitest'

import { buildE2EDatabaseUrl } from '../lib/e2e-database-url.mjs'

describe('buildE2EDatabaseUrl', () => {
  it('asosiy baza o\'rniga alohida _e2e bazasini ishlatadi', () => {
    expect(buildE2EDatabaseUrl('postgresql://u:p@db:5432/crmfy?schema=public')).toBe(
      'postgresql://u:p@db:5432/crmfy_e2e?schema=public'
    )
  })

  it('boshqa parametrlarni saqlaydi va sxemani public qiladi', () => {
    const url = new URL(buildE2EDatabaseUrl('postgresql://u:p@db:5432/crmfy?sslmode=require&schema=e2e'))
    expect(url.pathname).toBe('/crmfy_e2e')
    expect(url.searchParams.get('sslmode')).toBe('require')
    expect(url.searchParams.get('schema')).toBe('public')
  })

  it('qayta chaqirilganda qo\'shimchani takrorlamaydi', () => {
    const once = buildE2EDatabaseUrl('postgresql://u:p@db:5432/crmfy')
    expect(buildE2EDatabaseUrl(once)).toBe(once)
  })

  it('manzil berilmasa lokal bazaga qaytadi', () => {
    expect(buildE2EDatabaseUrl()).toContain('127.0.0.1:5432/postgres_e2e')
  })
})
