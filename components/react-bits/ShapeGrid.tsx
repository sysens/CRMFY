'use client'

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

type CanvasStrokeStyle = string | CanvasGradient | CanvasPattern
type ShapeGridDirection = 'diagonal' | 'up' | 'right' | 'down' | 'left'
type ShapeGridShape = 'square' | 'hexagon' | 'circle' | 'triangle'

interface GridOffset {
  x: number
  y: number
}

interface ShapeGridProps {
  direction?: ShapeGridDirection
  speed?: number
  borderColor?: CanvasStrokeStyle
  squareSize?: number
  hoverFillColor?: CanvasStrokeStyle
  shape?: ShapeGridShape
  hoverTrailAmount?: number
  className?: string
  fadeColor?: string
}

// Videokartasiz brauzer butun sahifani protsessorda qayta chizadi va kadrlarga ulgurmaydi: bosish ham,
// yozish ham kechikadi. Shuncha sekin kadrdan keyin fon harakatsiz naqsh bo'lib qoladi.
const SLOW_FRAME_MS = 50
const MAX_SLOW_FRAMES = 5
// Yashirin varaqda kadr umuman chizilmaydi, bunday uzilish sekinlik emas
const HIDDEN_TAB_GAP_MS = 1000

const getCellKey = (cell: GridOffset) => `${cell.x},${cell.y}`

const resolveCanvasStyle = (style: CanvasStrokeStyle): CanvasStrokeStyle => {
  if (typeof style !== 'string') {
    return style
  }

  const cssVariableMatch = /^var\((--[a-zA-Z0-9-_]+)\)$/.exec(style.trim())
  if (!cssVariableMatch) {
    return style
  }

  return getComputedStyle(document.documentElement).getPropertyValue(cssVariableMatch[1]).trim() || style
}

const drawHex = (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) => {
  ctx.beginPath()
  for (let index = 0; index < 6; index++) {
    const angle = (Math.PI / 3) * index
    const vx = cx + size * Math.cos(angle)
    const vy = cy + size * Math.sin(angle)
    if (index === 0) {
      ctx.moveTo(vx, vy)
    } else {
      ctx.lineTo(vx, vy)
    }
  }
  ctx.closePath()
}

const drawCircle = (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) => {
  ctx.beginPath()
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2)
  ctx.closePath()
}

const drawTriangle = (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, flip: boolean) => {
  ctx.beginPath()
  if (flip) {
    ctx.moveTo(cx, cy + size / 2)
    ctx.lineTo(cx + size / 2, cy - size / 2)
    ctx.lineTo(cx - size / 2, cy - size / 2)
  } else {
    ctx.moveTo(cx, cy - size / 2)
    ctx.lineTo(cx + size / 2, cy + size / 2)
    ctx.lineTo(cx - size / 2, cy + size / 2)
  }
  ctx.closePath()
}

export default function ShapeGrid({
  direction = 'right',
  speed = 1,
  borderColor = '#999',
  squareSize = 40,
  hoverFillColor = '#222',
  shape = 'square',
  hoverTrailAmount = 0,
  className,
  fadeColor = '#120F17',
}: ShapeGridProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const requestRef = useRef<number | null>(null)
  const gridOffset = useRef<GridOffset>({ x: 0, y: 0 })
  const hoveredCell = useRef<GridOffset | null>(null)
  const trailCells = useRef<GridOffset[]>([])
  const cellOpacities = useRef<Map<string, number>>(new Map())

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const isHex = shape === 'hexagon'
    const isTri = shape === 'triangle'
    const isCircle = shape === 'circle'
    const hexHoriz = squareSize * 1.5
    const hexVert = squareSize * Math.sqrt(3)
    let canvasWidth = 0
    let canvasHeight = 0
    let lastFrameAt = 0
    let slowFrames = 0
    let isFrozen = false

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvasWidth = rect.width
      canvasHeight = rect.height
      canvas.width = Math.max(1, Math.floor(rect.width * dpr))
      canvas.height = Math.max(1, Math.floor(rect.height * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (isFrozen) drawGrid()
    }

    const setHoveredCell = (nextCell: GridOffset) => {
      const currentCell = hoveredCell.current
      if (currentCell?.x === nextCell.x && currentCell.y === nextCell.y) {
        return
      }

      if (currentCell && hoverTrailAmount > 0) {
        trailCells.current.unshift({ ...currentCell })
        trailCells.current.length = Math.min(trailCells.current.length, hoverTrailAmount)
      }

      hoveredCell.current = nextCell
    }

    const updateCellOpacities = () => {
      const targets = new Map<string, number>()

      if (hoveredCell.current) {
        targets.set(getCellKey(hoveredCell.current), 1)
      }

      if (hoverTrailAmount > 0) {
        trailCells.current.forEach((cell, index) => {
          const key = getCellKey(cell)
          if (!targets.has(key)) {
            targets.set(key, (trailCells.current.length - index) / (trailCells.current.length + 1))
          }
        })
      }

      targets.forEach((_target, key) => {
        if (!cellOpacities.current.has(key)) {
          cellOpacities.current.set(key, 0)
        }
      })

      Array.from(cellOpacities.current).forEach(([key, opacity]) => {
        const target = targets.get(key) ?? 0
        const nextOpacity = opacity + (target - opacity) * 0.15
        if (nextOpacity < 0.005) {
          cellOpacities.current.delete(key)
        } else {
          cellOpacities.current.set(key, nextOpacity)
        }
      })
    }

    const fillCell = (cellKey: string, drawShape: () => void, fillStyle: CanvasStrokeStyle) => {
      const alpha = cellOpacities.current.get(cellKey)
      if (!alpha) return

      ctx.globalAlpha = alpha
      ctx.fillStyle = fillStyle
      drawShape()
      ctx.fill()
      ctx.globalAlpha = 1
    }

    const drawGrid = () => {
      ctx.clearRect(0, 0, canvasWidth, canvasHeight)
      const resolvedBorderColor = resolveCanvasStyle(borderColor)
      const resolvedHoverFillColor = resolveCanvasStyle(hoverFillColor)

      if (isHex) {
        const colShift = Math.floor(gridOffset.current.x / hexHoriz)
        const offsetX = ((gridOffset.current.x % hexHoriz) + hexHoriz) % hexHoriz
        const offsetY = ((gridOffset.current.y % hexVert) + hexVert) % hexVert
        const cols = Math.ceil(canvasWidth / hexHoriz) + 3
        const rows = Math.ceil(canvasHeight / hexVert) + 3

        for (let col = -2; col < cols; col++) {
          for (let row = -2; row < rows; row++) {
            const cx = col * hexHoriz + offsetX
            const cy = row * hexVert + ((col + colShift) % 2 !== 0 ? hexVert / 2 : 0) + offsetY
            fillCell(`${col},${row}`, () => drawHex(ctx, cx, cy, squareSize), resolvedHoverFillColor)
            drawHex(ctx, cx, cy, squareSize)
            ctx.strokeStyle = resolvedBorderColor
            ctx.stroke()
          }
        }
      } else if (isTri) {
        const halfW = squareSize / 2
        const colShift = Math.floor(gridOffset.current.x / halfW)
        const rowShift = Math.floor(gridOffset.current.y / squareSize)
        const offsetX = ((gridOffset.current.x % halfW) + halfW) % halfW
        const offsetY = ((gridOffset.current.y % squareSize) + squareSize) % squareSize
        const cols = Math.ceil(canvasWidth / halfW) + 4
        const rows = Math.ceil(canvasHeight / squareSize) + 4

        for (let col = -2; col < cols; col++) {
          for (let row = -2; row < rows; row++) {
            const cx = col * halfW + offsetX
            const cy = row * squareSize + squareSize / 2 + offsetY
            const flip = ((col + colShift + row + rowShift) % 2 + 2) % 2 !== 0
            fillCell(`${col},${row}`, () => drawTriangle(ctx, cx, cy, squareSize, flip), resolvedHoverFillColor)
            drawTriangle(ctx, cx, cy, squareSize, flip)
            ctx.strokeStyle = resolvedBorderColor
            ctx.stroke()
          }
        }
      } else {
        const offsetX = ((gridOffset.current.x % squareSize) + squareSize) % squareSize
        const offsetY = ((gridOffset.current.y % squareSize) + squareSize) % squareSize
        const cols = Math.ceil(canvasWidth / squareSize) + 3
        const rows = Math.ceil(canvasHeight / squareSize) + 3

        for (let col = -2; col < cols; col++) {
          for (let row = -2; row < rows; row++) {
            const x = col * squareSize + offsetX
            const y = row * squareSize + offsetY
            const cellKey = `${col},${row}`
            if (isCircle) {
              const cx = x + squareSize / 2
              const cy = y + squareSize / 2
              fillCell(cellKey, () => drawCircle(ctx, cx, cy, squareSize), resolvedHoverFillColor)
              drawCircle(ctx, cx, cy, squareSize)
              ctx.strokeStyle = resolvedBorderColor
              ctx.stroke()
            } else {
              const alpha = cellOpacities.current.get(cellKey)
              if (alpha) {
                ctx.globalAlpha = alpha
                ctx.fillStyle = resolvedHoverFillColor
                ctx.fillRect(x, y, squareSize, squareSize)
                ctx.globalAlpha = 1
              }
              ctx.strokeStyle = resolvedBorderColor
              ctx.strokeRect(x, y, squareSize, squareSize)
            }
          }
        }
      }

      const radius = Math.sqrt(canvasWidth ** 2 + canvasHeight ** 2) / 2
      const gradient = ctx.createRadialGradient(canvasWidth / 2, canvasHeight / 2, 0, canvasWidth / 2, canvasHeight / 2, radius)
      gradient.addColorStop(0, 'rgba(0, 0, 0, 0)')
      gradient.addColorStop(1, fadeColor)

      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, canvasWidth, canvasHeight)
    }

    const updateAnimation = (timestamp: number) => {
      const frameMs = timestamp - lastFrameAt
      if (lastFrameAt && frameMs < HIDDEN_TAB_GAP_MS) {
        slowFrames = Math.max(0, slowFrames + (frameMs > SLOW_FRAME_MS ? 1 : -1))
      }
      lastFrameAt = timestamp

      if (slowFrames >= MAX_SLOW_FRAMES) {
        isFrozen = true
        cellOpacities.current.clear()
        drawGrid()
        return
      }

      const effectiveSpeed = Math.max(speed, 0.1)
      const wrapX = isHex ? hexHoriz * 2 : squareSize
      const wrapY = isHex ? hexVert : isTri ? squareSize * 2 : squareSize

      if (direction === 'right' || direction === 'diagonal') {
        gridOffset.current.x = (gridOffset.current.x - effectiveSpeed + wrapX) % wrapX
      }
      if (direction === 'left') {
        gridOffset.current.x = (gridOffset.current.x + effectiveSpeed + wrapX) % wrapX
      }
      if (direction === 'up') {
        gridOffset.current.y = (gridOffset.current.y + effectiveSpeed + wrapY) % wrapY
      }
      if (direction === 'down' || direction === 'diagonal') {
        gridOffset.current.y = (gridOffset.current.y - effectiveSpeed + wrapY) % wrapY
      }

      updateCellOpacities()
      drawGrid()
      requestRef.current = requestAnimationFrame(updateAnimation)
    }

    const handleMouseMove = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      const mouseX = event.clientX - rect.left
      const mouseY = event.clientY - rect.top

      if (isHex) {
        const colShift = Math.floor(gridOffset.current.x / hexHoriz)
        const offsetX = ((gridOffset.current.x % hexHoriz) + hexHoriz) % hexHoriz
        const offsetY = ((gridOffset.current.y % hexVert) + hexVert) % hexVert
        const col = Math.round((mouseX - offsetX) / hexHoriz)
        const rowOffset = (col + colShift) % 2 !== 0 ? hexVert / 2 : 0
        setHoveredCell({ x: col, y: Math.round((mouseY - offsetY - rowOffset) / hexVert) })
        return
      }

      const cellSize = isTri ? squareSize / 2 : squareSize
      const offsetX = ((gridOffset.current.x % cellSize) + cellSize) % cellSize
      const offsetY = ((gridOffset.current.y % squareSize) + squareSize) % squareSize
      const col = isCircle
        ? Math.round((mouseX - offsetX) / squareSize)
        : Math.floor((mouseX - offsetX) / cellSize)
      const row = isCircle
        ? Math.round((mouseY - offsetY) / squareSize)
        : Math.floor((mouseY - offsetY) / squareSize)
      setHoveredCell({ x: col, y: row })
    }

    const handleMouseLeave = () => {
      if (hoveredCell.current && hoverTrailAmount > 0) {
        trailCells.current.unshift({ ...hoveredCell.current })
        trailCells.current.length = Math.min(trailCells.current.length, hoverTrailAmount)
      }
      hoveredCell.current = null
    }

    resizeCanvas()
    const resizeObserver = new ResizeObserver(resizeCanvas)
    resizeObserver.observe(canvas)
    window.addEventListener('mousemove', handleMouseMove, { passive: true })
    window.addEventListener('blur', handleMouseLeave)
    requestRef.current = requestAnimationFrame(updateAnimation)

    return () => {
      resizeObserver.disconnect()
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('blur', handleMouseLeave)
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current)
      }
    }
  }, [direction, speed, borderColor, hoverFillColor, squareSize, shape, hoverTrailAmount, fadeColor])

  return <canvas aria-hidden="true" ref={canvasRef} className={cn('block h-full w-full border-none', className)} />
}
