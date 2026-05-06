import * as THREE from 'three'
import type { TouchPoint, TouchTexture } from './types'

const TEXTURE_SIZE = 64
const MAX_AGE = 64

export const createTouchTexture = (): TouchTexture => {
  const canvas = document.createElement('canvas')
  canvas.width = TEXTURE_SIZE
  canvas.height = TEXTURE_SIZE

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('2D context not available')
  }

  const texture = new THREE.Texture(canvas)
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false

  const trail: TouchPoint[] = []
  let last: { x: number; y: number } | null = null
  let radius = 0.1 * TEXTURE_SIZE

  const clear = () => {
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }

  const drawPoint = (point: TouchPoint) => {
    const pos = { x: point.x * TEXTURE_SIZE, y: (1 - point.y) * TEXTURE_SIZE }
    const easeOutSine = (t: number) => Math.sin((t * Math.PI) / 2)
    const easeOutQuad = (t: number) => -t * (t - 2)
    const warmup = MAX_AGE * 0.3
    const fadeAge = 1 - (point.age - warmup) / (MAX_AGE * 0.7)
    const fade = point.age < warmup ? easeOutSine(point.age / warmup) : easeOutQuad(fadeAge) || 0
    const intensity = fade * point.force
    const color = `${((point.vx + 1) / 2) * 255}, ${((point.vy + 1) / 2) * 255}, ${intensity * 255}`
    const offset = TEXTURE_SIZE * 5

    ctx.shadowOffsetX = offset
    ctx.shadowOffsetY = offset
    ctx.shadowBlur = radius
    ctx.shadowColor = `rgba(${color},${0.22 * intensity})`
    ctx.beginPath()
    ctx.fillStyle = 'rgba(255,0,0,1)'
    ctx.arc(pos.x - offset, pos.y - offset, radius, 0, Math.PI * 2)
    ctx.fill()
  }

  const addTouch = (norm: { x: number; y: number }) => {
    let force = 0
    let vx = 0
    let vy = 0

    if (last) {
      const dx = norm.x - last.x
      const dy = norm.y - last.y
      if (dx === 0 && dy === 0) return
      const distanceSquared = dx * dx + dy * dy
      const distance = Math.sqrt(distanceSquared)
      vx = dx / (distance || 1)
      vy = dy / (distance || 1)
      force = Math.min(distanceSquared * 10000, 1)
    }

    last = { x: norm.x, y: norm.y }
    trail.push({ x: norm.x, y: norm.y, age: 0, force, vx, vy })
  }

  const update = () => {
    clear()
    for (let index = trail.length - 1; index >= 0; index--) {
      const point = trail[index]
      const drift = point.force * (1 / MAX_AGE) * (1 - point.age / MAX_AGE)
      point.x += point.vx * drift
      point.y += point.vy * drift
      point.age += 1
      if (point.age > MAX_AGE) {
        trail.splice(index, 1)
      }
    }
    trail.forEach(drawPoint)
    texture.needsUpdate = true
  }

  clear()

  return {
    canvas,
    texture,
    addTouch,
    update,
    set radiusScale(value: number) {
      radius = 0.1 * TEXTURE_SIZE * value
    },
    get radiusScale() {
      return radius / (0.1 * TEXTURE_SIZE)
    },
    size: TEXTURE_SIZE,
  }
}
