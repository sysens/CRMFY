'use client'

import { useEffect, useRef } from 'react'
import { Effect, EffectComposer, EffectPass, RenderPass } from 'postprocessing'
import * as THREE from 'three'
import { cn } from '@/lib/utils'
import { createLiquidEffect, createNoiseEffect } from './pixel-blast/effects'
import { FRAGMENT_SRC, VERTEX_SRC } from './pixel-blast/shaders'
import { createTouchTexture } from './pixel-blast/touch-texture'
import { MAX_CLICKS, SHAPE_MAP, type PixelBlastProps, type TouchTexture } from './pixel-blast/types'

type PixelBlastUniformValue = THREE.Vector2 | THREE.Color | THREE.Vector2[] | Float32Array | number

interface PixelBlastUniforms extends Record<string, THREE.IUniform<PixelBlastUniformValue>> {
  uResolution: { value: THREE.Vector2 }
  uTime: { value: number }
  uColor: { value: THREE.Color }
  uClickPos: { value: THREE.Vector2[] }
  uClickTimes: { value: Float32Array }
  uShapeType: { value: number }
  uPixelSize: { value: number }
  uScale: { value: number }
  uDensity: { value: number }
  uPixelJitter: { value: number }
  uEnableRipples: { value: number }
  uRippleSpeed: { value: number }
  uRippleThickness: { value: number }
  uRippleIntensity: { value: number }
  uEdgeFade: { value: number }
}

interface PixelBlastRuntime {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.OrthographicCamera
  material: THREE.ShaderMaterial
  clock: THREE.Clock
  clickIx: number
  uniforms: PixelBlastUniforms
  resizeObserver: ResizeObserver
  raf: number
  quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  composer?: EffectComposer
  touch?: TouchTexture
  liquidEffect?: ReturnType<typeof createLiquidEffect>
  noiseEffect?: ReturnType<typeof createNoiseEffect>
  removePointerListeners: () => void
}

const randomFloat = (): number => {
  if (window.crypto?.getRandomValues) {
    const u32 = new Uint32Array(1)
    window.crypto.getRandomValues(u32)
    return u32[0] / 0xffffffff
  }
  return Math.random()
}

const disposeRuntime = (runtime: PixelBlastRuntime, container: HTMLDivElement) => {
  runtime.resizeObserver.disconnect()
  runtime.removePointerListeners()
  cancelAnimationFrame(runtime.raf)
  runtime.quad.geometry.dispose()
  runtime.material.dispose()
  runtime.composer?.dispose()
  runtime.touch?.texture.dispose()
  runtime.renderer.dispose()
  runtime.renderer.forceContextLoss()
  if (runtime.renderer.domElement.parentElement === container) {
    container.removeChild(runtime.renderer.domElement)
  }
}

export default function PixelBlast({
  variant = 'square',
  pixelSize = 3,
  color = '#B497CF',
  className,
  style,
  antialias = true,
  patternScale = 2,
  patternDensity = 1,
  liquid = false,
  liquidStrength = 0.1,
  liquidRadius = 1,
  pixelSizeJitter = 0,
  enableRipples = true,
  rippleIntensityScale = 1,
  rippleThickness = 0.1,
  rippleSpeed = 0.3,
  liquidWobbleSpeed = 4.5,
  autoPauseOffscreen = true,
  speed = 0.5,
  transparent = true,
  edgeFade = 0.5,
  noiseAmount = 0,
}: PixelBlastProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const runtimeRef = useRef<PixelBlastRuntime | null>(null)
  const visibilityRef = useRef({ visible: true })
  const speedRef = useRef(speed)

  useEffect(() => {
    speedRef.current = speed
  }, [speed])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    if (!autoPauseOffscreen) {
      visibilityRef.current.visible = true
      return
    }

    const observer = new IntersectionObserver(([entry]) => {
      visibilityRef.current.visible = Boolean(entry?.isIntersecting)
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [autoPauseOffscreen])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias,
        alpha: true,
        powerPreference: 'high-performance',
      })
    } catch {
      return
    }

    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    if (transparent) renderer.setClearAlpha(0)
    else renderer.setClearColor(0x000000, 1)
    container.appendChild(renderer.domElement)

    const uniforms: PixelBlastUniforms = {
      uResolution: { value: new THREE.Vector2(0, 0) },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uClickPos: { value: Array.from({ length: MAX_CLICKS }, () => new THREE.Vector2(-1, -1)) },
      uClickTimes: { value: new Float32Array(MAX_CLICKS) },
      uShapeType: { value: SHAPE_MAP[variant] ?? 0 },
      uPixelSize: { value: pixelSize * renderer.getPixelRatio() },
      uScale: { value: patternScale },
      uDensity: { value: patternDensity },
      uPixelJitter: { value: pixelSizeJitter },
      uEnableRipples: { value: enableRipples ? 1 : 0 },
      uRippleSpeed: { value: rippleSpeed },
      uRippleThickness: { value: rippleThickness },
      uRippleIntensity: { value: rippleIntensityScale },
      uEdgeFade: { value: edgeFade },
    }

    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SRC,
      fragmentShader: FRAGMENT_SRC,
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      glslVersion: THREE.GLSL3,
    })
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
    scene.add(quad)

    const setSize = () => {
      const width = container.clientWidth || 1
      const height = container.clientHeight || 1
      renderer.setSize(width, height, false)
      uniforms.uResolution.value.set(renderer.domElement.width, renderer.domElement.height)
      uniforms.uPixelSize.value = pixelSize * renderer.getPixelRatio()
      runtimeRef.current?.composer?.setSize(renderer.domElement.width, renderer.domElement.height)
    }
    const resizeObserver = new ResizeObserver(setSize)
    resizeObserver.observe(container)
    setSize()

    let touch: TouchTexture | undefined
    const effects: Effect[] = []
    const liquidEffect = liquid ? createLiquidEffect((touch = createTouchTexture()).texture, { strength: liquidStrength, freq: liquidWobbleSpeed }) : undefined
    if (liquidEffect) effects.push(liquidEffect)
    const noiseEffect = noiseAmount > 0 ? createNoiseEffect(noiseAmount) : undefined
    if (noiseEffect) effects.push(noiseEffect)
    const composer = effects.length > 0 ? new EffectComposer(renderer) : undefined
    if (composer) {
      composer.addPass(new RenderPass(scene, camera))
      const effectPass = new EffectPass(camera, ...effects)
      effectPass.renderToScreen = true
      composer.addPass(effectPass)
      composer.setSize(renderer.domElement.width, renderer.domElement.height)
    }
    if (touch) touch.radiusScale = liquidRadius

    const mapToPixels = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      const scaleX = renderer.domElement.width / rect.width
      const scaleY = renderer.domElement.height / rect.height
      return {
        x: (event.clientX - rect.left) * scaleX,
        y: (rect.height - (event.clientY - rect.top)) * scaleY,
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      const point = mapToPixels(event)
      const ix = runtimeRef.current?.clickIx ?? 0
      uniforms.uClickPos.value[ix].set(point.x, point.y)
      uniforms.uClickTimes.value[ix] = uniforms.uTime.value
      if (runtimeRef.current) runtimeRef.current.clickIx = (ix + 1) % MAX_CLICKS
    }
    const onPointerMove = (event: PointerEvent) => {
      if (!touch) return
      const point = mapToPixels(event)
      touch.addTouch({ x: point.x / renderer.domElement.width, y: point.y / renderer.domElement.height })
    }
    renderer.domElement.addEventListener('pointerdown', onPointerDown, { passive: true })
    renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true })

    const clock = new THREE.Clock()
    const timeOffset = randomFloat() * 1000
    const animate = () => {
      if (!autoPauseOffscreen || visibilityRef.current.visible) {
        uniforms.uTime.value = timeOffset + clock.getElapsedTime() * speedRef.current
        const liquidTime = liquidEffect?.uniforms.get('uTime')
        const noiseTime = noiseEffect?.uniforms.get('uTime')
        if (liquidTime) liquidTime.value = uniforms.uTime.value
        if (noiseTime) noiseTime.value = uniforms.uTime.value
        touch?.update()
        composer ? composer.render() : renderer.render(scene, camera)
      }
      const runtime = runtimeRef.current
      if (runtime) runtime.raf = requestAnimationFrame(animate)
    }

    runtimeRef.current = {
      renderer,
      scene,
      camera,
      material,
      clock,
      clickIx: 0,
      uniforms,
      resizeObserver,
      raf: requestAnimationFrame(animate),
      quad,
      composer,
      touch,
      liquidEffect,
      noiseEffect,
      removePointerListeners: () => {
        renderer.domElement.removeEventListener('pointerdown', onPointerDown)
        renderer.domElement.removeEventListener('pointermove', onPointerMove)
      },
    }

    return () => {
      if (runtimeRef.current) {
        disposeRuntime(runtimeRef.current, container)
        runtimeRef.current = null
      }
    }
  }, [antialias, autoPauseOffscreen, color, edgeFade, enableRipples, liquid, liquidRadius, liquidStrength, liquidWobbleSpeed, noiseAmount, patternDensity, patternScale, pixelSize, pixelSizeJitter, rippleIntensityScale, rippleSpeed, rippleThickness, transparent, variant])

  useEffect(() => {
    const runtime = runtimeRef.current
    if (!runtime) return

    runtime.uniforms.uShapeType.value = SHAPE_MAP[variant] ?? 0
    runtime.uniforms.uPixelSize.value = pixelSize * runtime.renderer.getPixelRatio()
    runtime.uniforms.uColor.value.set(color)
    runtime.uniforms.uScale.value = patternScale
    runtime.uniforms.uDensity.value = patternDensity
    runtime.uniforms.uPixelJitter.value = pixelSizeJitter
    runtime.uniforms.uEnableRipples.value = enableRipples ? 1 : 0
    runtime.uniforms.uRippleIntensity.value = rippleIntensityScale
    runtime.uniforms.uRippleThickness.value = rippleThickness
    runtime.uniforms.uRippleSpeed.value = rippleSpeed
    runtime.uniforms.uEdgeFade.value = edgeFade
    if (transparent) runtime.renderer.setClearAlpha(0)
    else runtime.renderer.setClearColor(0x000000, 1)
    const liquidStrengthUniform = runtime.liquidEffect?.uniforms.get('uStrength')
    const liquidFrequencyUniform = runtime.liquidEffect?.uniforms.get('uFreq')
    if (liquidStrengthUniform) liquidStrengthUniform.value = liquidStrength
    if (liquidFrequencyUniform) liquidFrequencyUniform.value = liquidWobbleSpeed
    if (runtime.touch) runtime.touch.radiusScale = liquidRadius
  }, [color, edgeFade, enableRipples, liquidRadius, liquidStrength, liquidWobbleSpeed, patternDensity, patternScale, pixelSize, pixelSizeJitter, rippleIntensityScale, rippleSpeed, rippleThickness, transparent, variant])

  return <div ref={containerRef} aria-hidden="true" className={cn('relative h-full w-full overflow-hidden', className)} style={style} />
}
