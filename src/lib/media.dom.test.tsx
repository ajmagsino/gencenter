/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, act } from '@testing-library/react'
import { useInView } from './media'

/**
 * The saving these tests protect is "no network until the tile is looked at".
 * If `useInView` ever starts returning true on mount, every video in the
 * library fires a request on every page load again — which is what put the
 * project over its egress quota in the first place.
 */

type Cb = (entries: { isIntersecting: boolean }[]) => void
let triggers: Cb[] = []
let disconnects = 0

class FakeObserver {
  constructor(cb: Cb) {
    triggers.push(cb)
  }
  observe() {}
  disconnect() {
    disconnects++
  }
}

function Harness() {
  const { ref, seen } = useInView<HTMLDivElement>()
  return <div ref={ref}>{seen ? <video data-testid="vid" /> : null}</div>
}

describe('useInView', () => {
  beforeEach(() => {
    triggers = []
    disconnects = 0
    vi.stubGlobal('IntersectionObserver', FakeObserver)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('mounts nothing until the tile comes into view', () => {
    render(<Harness />)
    expect(screen.queryByTestId('vid')).toBeNull()
  })

  it('mounts once the tile intersects', () => {
    render(<Harness />)
    act(() => triggers[0]([{ isIntersecting: true }]))
    expect(screen.queryByTestId('vid')).not.toBeNull()
  })

  it('ignores a non-intersecting callback', () => {
    // Observers fire on registration too; that must not count as seen.
    render(<Harness />)
    act(() => triggers[0]([{ isIntersecting: false }]))
    expect(screen.queryByTestId('vid')).toBeNull()
  })

  it('stops observing after the first sighting', () => {
    render(<Harness />)
    act(() => triggers[0]([{ isIntersecting: true }]))
    expect(disconnects).toBeGreaterThan(0)
  })

  it('latches — scrolling back past a tile does not re-mount it', () => {
    render(<Harness />)
    act(() => triggers[0]([{ isIntersecting: true }]))
    const first = screen.getByTestId('vid')
    act(() => triggers[0]([{ isIntersecting: false }]))
    expect(screen.getByTestId('vid')).toBe(first)
  })

  it('falls back to visible where IntersectionObserver is missing', () => {
    // Losing the saving is acceptable; showing an empty grid is not.
    vi.stubGlobal('IntersectionObserver', undefined)
    render(<Harness />)
    expect(screen.queryByTestId('vid')).not.toBeNull()
  })
})
