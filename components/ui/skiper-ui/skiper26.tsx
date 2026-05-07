'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTheme } from 'next-themes'

export type AnimationVariant = 'circle' | 'rectangle' | 'circle-blur'
export type AnimationStart =
  | 'bottom-up'
  | 'top-down'
  | 'left-right'
  | 'right-left'
  | 'center'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'

interface Animation {
  css: string
  name: string
}

interface ThemeToggleOptions {
  blur?: boolean
  start?: AnimationStart
  variant?: AnimationVariant
}

type ViewTransitionHandle = {
  finished: Promise<void>
  ready: Promise<void>
  updateCallbackDone: Promise<void>
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => ViewTransitionHandle
}

const STYLE_ID = 'theme-transition-styles'

export function useThemeToggle({
  variant = 'circle',
  start = 'top-right',
  blur = true,
}: ThemeToggleOptions = {}) {
  const { resolvedTheme, setTheme, theme } = useTheme()
  const [isDark, setIsDark] = useState(false)

  useEffect(() => {
    setIsDark(resolvedTheme === 'dark')
  }, [resolvedTheme])

  const updateStyles = useCallback((css: string) => {
    if (typeof window === 'undefined') return

    let styleElement = document.getElementById(STYLE_ID) as HTMLStyleElement | null
    if (!styleElement) {
      styleElement = document.createElement('style')
      styleElement.id = STYLE_ID
      document.head.appendChild(styleElement)
    }

    styleElement.textContent = css
  }, [])

  const toggleTheme = useCallback(() => {
    const nextTheme = theme === 'dark' || resolvedTheme === 'dark' ? 'light' : 'dark'
    setIsDark(nextTheme === 'dark')
    updateStyles(createAnimation(variant, start, blur).css)

    if (typeof window === 'undefined') {
      setTheme(nextTheme)
      return
    }

    const viewTransitionDocument = document as ViewTransitionDocument
    const switchTheme = () => setTheme(nextTheme)

    if (!viewTransitionDocument.startViewTransition) {
      switchTheme()
      return
    }

    viewTransitionDocument.startViewTransition(switchTheme)
  }, [blur, resolvedTheme, setTheme, start, theme, updateStyles, variant])

  return { isDark, setIsDark, toggleTheme }
}

export function createAnimation(
  variant: AnimationVariant,
  start: AnimationStart = 'center',
  blur = false
): Animation {
  if (variant === 'rectangle') {
    const clipPath = getRectangleClipPath(start)
    return {
      name: `${variant}-${start}${blur ? '-blur' : ''}`,
      css: viewTransitionCss(`
        ::view-transition-new(root) {
          animation-name: reveal-theme;
          ${blur ? 'filter: blur(2px);' : ''}
        }
        @keyframes reveal-theme {
          from {
            clip-path: ${clipPath.from};
            ${blur ? 'filter: blur(8px);' : ''}
          }
          55% {
            ${blur ? 'filter: blur(3px);' : ''}
          }
          to {
            clip-path: ${clipPath.to};
            ${blur ? 'filter: blur(0px);' : ''}
          }
        }
      `),
    }
  }

  const clipPosition = start === 'center' ? '50% 50%' : getCirclePosition(start)
  const maxCircle = variant === 'circle-blur' ? '180vmax' : '150vmax'

  return {
    name: `${variant}-${start}${blur ? '-blur' : ''}`,
    css: viewTransitionCss(`
      ::view-transition-new(root) {
        animation-name: reveal-theme;
        ${blur || variant === 'circle-blur' ? 'filter: blur(2px);' : ''}
      }
      @keyframes reveal-theme {
        from {
          clip-path: circle(0 at ${clipPosition});
          ${blur || variant === 'circle-blur' ? 'filter: blur(8px);' : ''}
        }
        55% {
          ${blur || variant === 'circle-blur' ? 'filter: blur(3px);' : ''}
        }
        to {
          clip-path: circle(${maxCircle} at ${clipPosition});
          ${blur || variant === 'circle-blur' ? 'filter: blur(0px);' : ''}
        }
      }
    `),
  }
}

function viewTransitionCss(innerCss: string): string {
  return `
    ::view-transition-group(root) {
      animation-duration: 0.72s;
      animation-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
    }
    ::view-transition-old(root),
    .dark::view-transition-old(root) {
      animation: none;
      z-index: -1;
    }
    ${innerCss}
  `
}

function getCirclePosition(start: AnimationStart): string {
  switch (start) {
    case 'top-left':
      return '0% 0%'
    case 'top-right':
      return '100% 0%'
    case 'bottom-left':
      return '0% 100%'
    case 'bottom-right':
      return '100% 100%'
    default:
      return '50% 50%'
  }
}

function getRectangleClipPath(start: AnimationStart): { from: string; to: string } {
  switch (start) {
    case 'top-down':
      return {
        from: 'polygon(0% 0%, 100% 0%, 100% 0%, 0% 0%)',
        to: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)',
      }
    case 'left-right':
      return {
        from: 'polygon(0% 0%, 0% 0%, 0% 100%, 0% 100%)',
        to: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)',
      }
    case 'right-left':
      return {
        from: 'polygon(100% 0%, 100% 0%, 100% 100%, 100% 100%)',
        to: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)',
      }
    default:
      return {
        from: 'polygon(0% 100%, 100% 100%, 100% 100%, 0% 100%)',
        to: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)',
      }
  }
}
