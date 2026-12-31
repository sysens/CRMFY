import type { KeyboardEvent } from 'react'

/** Strelkalar fokusni qidiruv maydoni va `data-search-result` qatorlari orasida ko'chiradi, Enter'ni tugmaning o'zi bajaradi */
export function moveSearchFocus(event: KeyboardEvent<HTMLElement>): void {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (!step) return

  event.preventDefault()
  const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('input, [data-search-result]')]
  stops[stops.findIndex((stop) => stop === document.activeElement) + step]?.focus()
}
