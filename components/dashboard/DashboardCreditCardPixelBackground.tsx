'use client'

import PixelBlast from '@/components/react-bits/PixelBlast'
import { cn } from '@/lib/utils'

interface DashboardCreditCardPixelBackgroundProps {
  className?: string
}

export function DashboardCreditCardPixelBackground({ className }: DashboardCreditCardPixelBackgroundProps) {
  return (
    <PixelBlast
      className={cn('absolute z-0 opacity-[0.55]', className)}
      color="#ff2d3d"
      edgeFade={0.18}
      enableRipples
      liquid
      liquidRadius={1.15}
      liquidStrength={0.08}
      liquidWobbleSpeed={4.2}
      patternDensity={1.12}
      patternScale={2.8}
      pixelSize={5}
      pixelSizeJitter={0.35}
      rippleIntensityScale={1.25}
      rippleSpeed={0.35}
      rippleThickness={0.11}
      speed={0.45}
      transparent
      variant="circle"
    />
  )
}
