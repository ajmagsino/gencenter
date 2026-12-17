import { useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'

/**
 * A number field you can drag.
 *
 * Point at it and drag — right/up raises, left/down lowers — or click in and
 * type. Both, because the two jobs are different: dragging is how you find a
 * value by eye, typing is how you set one you already know. A field that only
 * does one of them makes the other job tedious.
 *
 * `pointermove` is bound to the window rather than the input, because the
 * pointer leaves a 60px-wide field almost immediately and a listener on the
 * element would drop the drag the moment it did.
 */
export function Scrub({
  value,
  onChange,
  step = 1,
  min,
  max,
  /** Screen pixels per step. Lower is more sensitive. */
  sensitivity = 2,
  suffix,
  className,
  title,
}: {
  value: number
  onChange: (v: number) => void
  step?: number
  min?: number
  max?: number
  sensitivity?: number
  suffix?: string
  className?: string
  title?: string
}) {
  const [dragging, setDragging] = useState(false)
  const [typing, setTyping] = useState<string>()
  const start = useRef<{ x: number; y: number; from: number }>(null)

  const clamp = useCallback(
    (v: number) => {
      const snapped = Math.round(v / step) * step
      return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, snapped))
    },
    [step, min, max],
  )

  const onMove = useCallback(
    (e: PointerEvent) => {
      const s = start.current
      if (!s) return
      // Both axes drive it, and up counts as an increase, which is what a
      // pointer dragged "up" on a value control is always taken to mean.
      const delta = (e.clientX - s.x - (e.clientY - s.y)) / sensitivity
      onChange(clamp(s.from + delta * step))
    },
    [clamp, onChange, sensitivity, step],
  )

  const onUp = useCallback(() => {
    start.current = null
    setDragging(false)
  }, [])

  /*
    Listeners stay attached and gate on the ref, rather than being added when
    `dragging` turns true.

    Gating on the state meant the listeners arrived a render AFTER pointerdown,
    so a fast drag lost its first movements — and a pointerup that landed in that
    gap was never seen, leaving `dragging` stuck true so the value kept following
    the pointer with no button held. A ref is synchronous, so there is no gap.
  */
  useEffect(() => {
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [onMove, onUp])

  // The cursor has to survive leaving the element, or the drag looks like it
  // ended while it is still running.
  useEffect(() => {
    if (!dragging) return
    const prev = document.body.style.cursor
    document.body.style.cursor = 'ew-resize'
    return () => {
      document.body.style.cursor = prev
    }
  }, [dragging])

  const shown = typing ?? `${Math.round(value * 100) / 100}${suffix ?? ''}`

  return (
    <div
      title={title ?? 'Drag to change, or click to type'}
      onPointerDown={(e) => {
        // Let a click land in the field; only a drag from the chrome scrubs.
        if ((e.target as HTMLElement).tagName === 'INPUT' && typing !== undefined) return
        e.preventDefault()
        start.current = { x: e.clientX, y: e.clientY, from: value }
        setDragging(true)
      }}
      className={clsx(
        'group relative flex cursor-ew-resize items-center rounded-[3px] border bg-panel px-2 py-1.5 select-none',
        dragging ? 'border-accent' : 'border-line-soft hover:border-ink',
        className,
      )}
    >
      {typing !== undefined ? (
        <input
          autoFocus
          value={typing}
          onChange={(e) => setTyping(e.target.value)}
          onBlur={() => {
            const n = Number(typing)
            if (!Number.isNaN(n)) onChange(clamp(n))
            setTyping(undefined)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') setTyping(undefined)
          }}
          className="w-full bg-transparent text-[13px] text-ink outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setTyping(String(Math.round(value * 100) / 100))
          }}
          className="mono w-full cursor-ew-resize text-left text-[12px] text-ink"
        >
          {shown}
        </button>
      )}
      <span className="mono pointer-events-none absolute right-1.5 text-[9px] text-ink-faint opacity-0 transition-opacity group-hover:opacity-100">
        ⇔
      </span>
    </div>
  )
}
