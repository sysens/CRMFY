'use client'

import ShapeGrid from '@/components/react-bits/ShapeGrid'

export function AuthenticatedShapeGridBackground() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-background">
      <ShapeGrid
        borderColor="rgba(38 38 38)"
        className="opacity-70 dark:opacity-35"
        direction="diagonal"
        fadeColor="rgba(0, 0, 0, 0)"
        hoverFillColor="rgba(43, 127, 255, 0.18)"
        hoverTrailAmount={5}
        shape="square"
        speed={0.35}
        squareSize={44}
      />
      <div className="absolute inset-0 bg-background/72 dark:bg-background/50" />
    </div>
  )
}
