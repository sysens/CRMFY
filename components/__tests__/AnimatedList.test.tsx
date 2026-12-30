import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import AnimatedList from '@/components/AnimatedList'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("ekrandan keng jadval qatori ham ko'rinadi (telefonda qatorning 36% qismi ekranda)", async () => {
  const visibleRatio = 0.36
  // Haqiqiy brauzer kabi: kerakli ulush ekranda bo'lsagina "ko'rindi" deb xabar beradi
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private notify: IntersectionObserverCallback, private options?: IntersectionObserverInit) {}
    observe(target: Element) {
      const isIntersecting = visibleRatio >= Number(this.options?.threshold ?? 0)
      queueMicrotask(() => act(() => this.notify([{ target, isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver)))
    }
    unobserve() {}
    disconnect() {}
  })

  render(
    <table>
      <tbody>
        <AnimatedList items={['Dilnoza']} wrapperElement="tr" renderItem={(name) => <td>{name}</td>} />
      </tbody>
    </table>
  )

  await vi.waitFor(() => expect(screen.getByText('Dilnoza').closest('tr')?.style.opacity).toBe('1'))
})
