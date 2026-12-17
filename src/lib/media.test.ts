import { describe, expect, it } from 'vitest'
import { HOVER_INTENT_MS, posterSrc } from './media'

describe('posterSrc', () => {
  it('asks for a frame just past the start so the tile is not black', () => {
    expect(posterSrc('http://localhost:5180/media/a.mp4')).toBe(
      'http://localhost:5180/media/a.mp4#t=0.1',
    )
  })

  it('leaves an existing fragment alone rather than stacking a second one', () => {
    expect(posterSrc('https://x/a.mp4#t=2')).toBe('https://x/a.mp4#t=2')
  })

  it('keeps the query string intact — the fragment goes last', () => {
    // URLs can carry a cache query; a fragment must
    // not land in the middle of it or the request path changes.
    expect(posterSrc('https://x/a.mp4?width=400')).toBe('https://x/a.mp4?width=400#t=0.1')
  })
})

describe('HOVER_INTENT_MS', () => {
  it('is long enough that sweeping the cursor across the grid streams nothing', () => {
    // The whole point: a cursor crossing a tile in transit must not trigger a
    // multi-megabyte download. Anything under ~250ms fails that.
    expect(HOVER_INTENT_MS).toBeGreaterThanOrEqual(250)
    // But a deliberate hover still has to feel responsive.
    expect(HOVER_INTENT_MS).toBeLessThanOrEqual(600)
  })
})
