'use client'

import { useEffect, useState } from 'react'
import Aurora from '@/components/Aurora'

const AURORA_FADE_DELAY_MS = 500

export function HeroAuroraBackground() {
  const [hideFallback, setHideFallback] = useState(false)

  useEffect(() => {
    const t = window.setTimeout(() => setHideFallback(true), AURORA_FADE_DELAY_MS)
    return () => clearTimeout(t)
  }, [])

  return (
    <>
      {/* SVG filter: tolqinsimon (wavy) effekt – katta tolqinlar, kuchli displacement */}
      <svg className="absolute w-0 h-0 overflow-hidden" aria-hidden>
        <defs>
          <filter id="heroAuroraWave" x="-30%" y="-30%" width="160%" height="160%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0 0"
              numOctaves="10"
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="210"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>

      {/* CSS gradient: 100px qisqaroq, tolqinsimon, Aurora chiqguncha ko‘rinadi */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-0 bottom-[200px] transition-opacity duration-700 ease-out"
        style={{
          opacity: hideFallback ? 0 : 1,
          filter: 'url(#heroAuroraWave)',
          background: 'linear-gradient(to right, rgba(82,39,255,0.36) 0%, rgba(124,255,103,0.38) 50%, rgba(177,158,239,0.34) 100%)',
          maskImage: 'linear-gradient(to bottom, black 0%, black 75%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, black 0%, black 75%, transparent 100%)',
          maskSize: '100% 100%',
          WebkitMaskSize: '100% 100%',
        }}
        aria-hidden
      />

      {/* Aurora: keyinroq ustiga chiqadi, fallback esa fade out */}
      <div className="pointer-events-none absolute inset-0 z-0">
        <Aurora
          colorStops={['#5227FF', '#7cff67', '#B19EEF']}
          blend={0.5}
          amplitude={1.0}
          speed={1}
        />
      </div>
    </>
  )
}
