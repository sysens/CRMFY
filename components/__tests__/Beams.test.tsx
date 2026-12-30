import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

const canvas = vi.hoisted(() => ({ render: vi.fn<() => React.ReactNode>() }))

vi.mock("@react-three/fiber", () => ({ Canvas: () => canvas.render(), useFrame: vi.fn() }))
vi.mock("@react-three/drei", () => ({ PerspectiveCamera: () => null }))
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }))

async function renderBeams(webgl2: unknown) {
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(webgl2 as never)
  const { default: Beams } = await import("@/components/Beams")
  render(
    <main>
      <p>Vazifalar yuklamasi</p>
      <Beams />
    </main>
  )
  return getContext
}

describe("Beams", () => {
  beforeEach(() => {
    vi.resetModules()
    canvas.render.mockReset().mockReturnValue(<div data-testid="beams" />)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it("draws the beams when the browser has WebGL2", async () => {
    const loseContext = vi.fn()
    const getContext = await renderBeams({ getExtension: () => ({ loseContext }) })

    expect(screen.getByTestId("beams")).toBeInTheDocument()
    expect(getContext).toHaveBeenCalledExactlyOnceWith("webgl2")
    expect(loseContext).toHaveBeenCalledTimes(1)
  })

  it("leaves the page working when the browser has no WebGL2", async () => {
    await renderBeams(null)

    expect(canvas.render).not.toHaveBeenCalled()
    expect(screen.getByText("Vazifalar yuklamasi")).toBeInTheDocument()
  })

  it("leaves the page working when the renderer fails later", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    canvas.render.mockImplementation(() => {
      throw new Error("Error creating WebGL context.")
    })
    await renderBeams({ getExtension: () => null })

    expect(screen.queryByText("Xatolik yuz berdi")).not.toBeInTheDocument()
    expect(screen.getByText("Vazifalar yuklamasi")).toBeInTheDocument()
  })
})
