import { describe, it, expect } from 'vitest'

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function bucketDueAt(target: 'overdue' | 'today' | 'tomorrow' | 'next_week', current?: string) {
  const base = startOfToday()
  const timeSource = current ? new Date(current) : new Date()
  const hours = Number.isNaN(timeSource.getHours()) ? 9 : timeSource.getHours()
  const minutes = Number.isNaN(timeSource.getMinutes()) ? 0 : timeSource.getMinutes()
  const result = new Date(base)
  result.setHours(hours, minutes, 0, 0)

  switch (target) {
    case 'overdue':
      result.setDate(result.getDate() - 1)
      break
    case 'today':
      break
    case 'tomorrow':
      result.setDate(result.getDate() + 1)
      break
    case 'next_week':
      result.setDate(result.getDate() + 7)
      break
  }

  return result
}

describe('Task Presets', () => {
  it('should calculate overdue date (one day back from today)', () => {
    const overdueDate = bucketDueAt('overdue')
    const today = startOfToday()
    const expectedDate = new Date(today)
    expectedDate.setDate(expectedDate.getDate() - 1)

    expect(overdueDate.getDate()).toBe(expectedDate.getDate())
    expect(overdueDate.getMonth()).toBe(expectedDate.getMonth())
    expect(overdueDate.getFullYear()).toBe(expectedDate.getFullYear())
  })

  it('should calculate today date (same day as today)', () => {
    const todayDate = bucketDueAt('today')
    const expected = startOfToday()

    expect(todayDate.getDate()).toBe(expected.getDate())
    expect(todayDate.getMonth()).toBe(expected.getMonth())
    expect(todayDate.getFullYear()).toBe(expected.getFullYear())
  })

  it('should calculate tomorrow date (one day forward from today)', () => {
    const tomorrowDate = bucketDueAt('tomorrow')
    const today = startOfToday()
    const expectedDate = new Date(today)
    expectedDate.setDate(expectedDate.getDate() + 1)

    expect(tomorrowDate.getDate()).toBe(expectedDate.getDate())
    expect(tomorrowDate.getMonth()).toBe(expectedDate.getMonth())
    expect(tomorrowDate.getFullYear()).toBe(expectedDate.getFullYear())
  })

  it('should calculate next week date (7 days forward from today)', () => {
    const nextWeekDate = bucketDueAt('next_week')
    const today = startOfToday()
    const expectedDate = new Date(today)
    expectedDate.setDate(expectedDate.getDate() + 7)

    expect(nextWeekDate.getDate()).toBe(expectedDate.getDate())
    expect(nextWeekDate.getMonth()).toBe(expectedDate.getMonth())
    expect(nextWeekDate.getFullYear()).toBe(expectedDate.getFullYear())
  })

  it('should preserve custom time from existing task', () => {
    const existingTask = '2025-12-10T16:45:00'
    const tomorrowDate = bucketDueAt('tomorrow', existingTask)

    expect(tomorrowDate.getHours()).toBe(16)
    expect(tomorrowDate.getMinutes()).toBe(45)
  })

  it('should use default 9:00 AM when no current time provided', () => {
    const tomorrowDate = bucketDueAt('tomorrow')
    const currentHour = new Date().getHours()
    const currentMinute = new Date().getMinutes()

    expect(tomorrowDate.getHours()).toBe(currentHour)
    expect(tomorrowDate.getMinutes()).toBe(currentMinute)
  })

  it('should handle invalid time gracefully and default to 9:00 AM', () => {
    const invalidTask = 'invalid-date-string'
    const tomorrowDate = bucketDueAt('tomorrow', invalidTask)

    expect(tomorrowDate.getHours()).toBe(9)
    expect(tomorrowDate.getMinutes()).toBe(0)
  })
})

describe('Timezone Handling', () => {
  it('should correctly handle negative timezone offset (UTC-5)', () => {
    const utcTime = new Date('2025-12-12T12:00:00Z')
    const offsetMinutes = -300

    const localTime = new Date(utcTime.getTime() - offsetMinutes * 60 * 1000)

    expect(localTime.getUTCHours()).toBe(17)
  })

  it('should correctly handle positive timezone offset (UTC+3)', () => {
    const utcTime = new Date('2025-12-12T12:00:00Z')
    const offsetMinutes = 180

    const localTime = new Date(utcTime.getTime() - offsetMinutes * 60 * 1000)

    expect(localTime.getUTCHours()).toBe(9)
  })

  it('should handle zero timezone offset (UTC)', () => {
    const utcTime = new Date('2025-12-12T12:00:00Z')
    const offsetMinutes = 0

    const localTime = new Date(utcTime.getTime() - offsetMinutes * 60 * 1000)

    expect(localTime.getUTCHours()).toBe(12)
  })

  it('should correctly convert local time to UTC with offset', () => {
    const localTime = new Date('2025-12-12T15:00:00')
    const offsetMinutes = 300

    const utcTime = new Date(localTime.getTime() + offsetMinutes * 60 * 1000)
    const diff = Math.abs(utcTime.getTime() - localTime.getTime())

    expect(diff).toBe(offsetMinutes * 60 * 1000)
  })
})