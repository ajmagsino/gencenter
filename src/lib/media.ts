/**
 * Keeps the gallery grid light. Two habits of a naive `<video>` grid make a
 * big library slow (and, over a network, heavy):
 *
 *  1. `<video>` has no `loading="lazy"`. Mounting one per tile fires a metadata
 *     request for EVERY video in the library on every page load — 150 requests
 *     before the user has scrolled anywhere. `useInView` below fixes that by
 *     not mounting the element until its tile is near the viewport.
 *
 *  2. Hover-to-play streams the whole file. Sweeping the cursor across the grid
 *     downloads every tile it crosses — megabytes each, for previews nobody
 *     actually looked at. `HOVER_INTENT_MS` fixes that by requiring the cursor
 *     to settle before we start pulling video.
 */

import { useEffect, useRef, useState } from 'react'

/**
 * How long the cursor must rest on a tile before we start streaming it.
 *
 * Long enough that crossing a tile on the way somewhere else costs nothing,
 * short enough that a deliberate hover still feels instant.
 */
export const HOVER_INTENT_MS = 400

/**
 * Start loading a tile slightly before it scrolls into view, so the poster
 * frame is there by the time the user is looking at it.
 */
export const IN_VIEW_MARGIN = '300px'

/**
 * A media fragment asking the browser for a frame just past the start.
 *
 * With `preload="metadata"` alone a tile renders as a black rectangle. The
 * fragment coaxes out a real poster frame for a few hundred KB instead of the
 * whole file. Fragments are resolved client-side and never sent to the server,
 * so this does not change what is fetched — only how much of it.
 */
export function posterSrc(url: string): string {
  // Don't stack a second fragment onto a URL that already carries one.
  return url.includes('#') ? url : `${url}#t=0.1`
}

/**
 * True once the element has come within `IN_VIEW_MARGIN` of the viewport.
 *
 * Latches: once seen, it stays true and we stop observing. A tile that scrolls
 * back out keeps its loaded poster rather than re-fetching it on the way back.
 */
export function useInView<T extends Element>() {
  const ref = useRef<T | null>(null)
  const [seen, setSeen] = useState(false)

  useEffect(() => {
    if (seen) return
    const el = ref.current
    if (!el) return

    // Older browsers, and jsdom, have no IntersectionObserver. Falling back to
    // "visible" keeps the grid working; it just loses the egress saving.
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true)
      return
    }

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true)
          obs.disconnect()
        }
      },
      { rootMargin: IN_VIEW_MARGIN },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [seen])

  return { ref, seen }
}
