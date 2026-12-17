import { useEffect, useMemo, useRef } from 'react'
import clsx from 'clsx'
import { useStore } from '../lib/store'
import type { Generation } from '../lib/types'
import { getModel } from '../lib/registry'
import { Button, Empty, Label, Spinner } from './ui'
import { HOVER_INTENT_MS, posterSrc, useInView } from '../lib/media'

export function Stage() {
  const {
    generations: everything,
    batches,
    currentBatchId,
    filter,
    setFilter,
    select,
    selectedId,
    retryBatch,
  } = useStore()
  const generations = everything

  const current = useMemo(
    () => generations.filter((g) => g.batchId === currentBatchId),
    [generations, currentBatchId],
  )

  // Whole batches tend to fail together — an expired session or an empty
  // balance rejects every task identically — so offer to redo them as one.
  const failedInBatch = useMemo(
    () => current.filter((g) => g.state === 'fail').length,
    [current],
  )

  const earlier = useMemo(() => {
    const rest = generations.filter((g) => g.batchId !== currentBatchId)
    return groupByDay(rest)
  }, [generations, currentBatchId])

  const currentBatch = batches.find((b) => b.id === currentBatchId)
  const showAll = filter === 'all'

  return (
    <main className="flex h-full flex-1 flex-col overflow-hidden bg-canvas">
      {/* ------------------------------------------------------- toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b border-line-soft px-5 py-3">
        <SegBtn active={!showAll} onClick={() => setFilter('batch')}>
          This batch
        </SegBtn>
        <SegBtn active={showAll} onClick={() => setFilter('all')}>
          All output
        </SegBtn>

        {currentBatch && !showAll && (
          <span className="ml-2 truncate text-[12px] text-ink-faint">{currentBatch.title}</span>
        )}

        {currentBatchId && failedInBatch > 0 && !showAll && (
          <button
            type="button"
            onClick={() => void retryBatch(currentBatchId)}
            className="mono rounded-[3px] border border-accent/40 px-2 py-1 text-[10px] uppercase tracking-wide text-accent hover:bg-accent/10"
          >
            retry {failedInBatch} failed
          </button>
        )}

        <span className="ml-auto mono text-[10px] text-ink-faint">
          {generations.length.toLocaleString()} in library
        </span>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-5">
        {generations.length === 0 ? (
          <Empty
            title="Nothing generated yet"
            body="Pick a model on the left, write a prompt, and hit Generate. Everything you make lands here and stays — results are copied out of kie.ai before their links expire."
          />
        ) : showAll ? (
          <div className="flex flex-col gap-8">
            {groupByDay(generations).map(([day, items]) => (
              <Group key={day} title={day} items={items} onSelect={select} selectedId={selectedId} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {current.length > 0 && (
              <Grid items={current} onSelect={select} selectedId={selectedId} large />
            )}
            {earlier.map(([day, items]) => (
              <Group key={day} title={day} items={items} onSelect={select} selectedId={selectedId} />
            ))}
          </div>
        )}
      </div>
    </main>
  )
}

function SegBtn({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'mono rounded-[3px] px-2.5 py-1.5 text-[11px] font-semibold tracking-[0.1em] uppercase transition-colors',
        active ? 'bg-ink text-canvas' : 'border border-line-soft text-ink-dim hover:text-ink',
      )}
    >
      {children}
    </button>
  )
}

function Group({
  title,
  items,
  onSelect,
  selectedId,
}: {
  title: string
  items: Generation[]
  onSelect: (id: string) => void
  selectedId?: string
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Label>{title}</Label>
        <div className="h-px flex-1 bg-line-soft" />
        <span className="mono text-[10px] text-ink-faint">{items.length}</span>
      </div>
      <Grid items={items} onSelect={onSelect} selectedId={selectedId} />
    </section>
  )
}

function Grid({
  items,
  onSelect,
  selectedId,
  large,
}: {
  items: Generation[]
  onSelect: (id: string) => void
  selectedId?: string
  large?: boolean
}) {
  return (
    <div
      className={clsx(
        'grid gap-3',
        large
          ? 'grid-cols-[repeat(auto-fill,minmax(240px,1fr))]'
          : 'grid-cols-[repeat(auto-fill,minmax(132px,1fr))]',
      )}
    >
      {items.map((g) => (
        <Tile key={g.id} gen={g} onSelect={onSelect} selected={selectedId === g.id} large={large} />
      ))}
    </div>
  )
}

// -------------------------------------------------------------- video tile

/**
 * A video thumbnail that costs nothing until it is looked at.
 *
 * The `<video>` element is not mounted at all until the tile nears the
 * viewport, and even then it only pulls metadata — the full stream starts once
 * the cursor has rested on it for `HOVER_INTENT_MS`. See `lib/media.ts` for why
 * both halves matter.
 */
function VideoTile({ src }: { src: string }) {
  const { ref, seen } = useInView<HTMLDivElement>()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // A tile can unmount mid-countdown (filter change, batch switch); don't leave
  // a pending timer holding a closure over a dead element.
  useEffect(() => () => clearTimeout(timer.current), [])

  const stop = () => {
    clearTimeout(timer.current)
    timer.current = undefined
    const v = videoRef.current
    if (!v) return
    v.pause()
    // Back to the poster frame, not to 0 — 0 is often a black leader frame.
    v.currentTime = 0.1
  }

  return (
    <div
      ref={ref}
      className="h-full w-full bg-panel-2"
      onMouseEnter={() => {
        clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          void videoRef.current?.play().catch(() => {})
        }, HOVER_INTENT_MS)
      }}
      onMouseLeave={stop}
    >
      {seen && (
        <video
          ref={videoRef}
          src={posterSrc(src)}
          muted
          loop
          playsInline
          preload="metadata"
          className="h-full w-full object-cover"
        />
      )}
    </div>
  )
}

// ------------------------------------------------------------------- tile

function Tile({
  gen,
  onSelect,
  selected,
  large,
}: {
  gen: Generation
  onSelect: (id: string) => void
  selected: boolean
  large?: boolean
}) {
  const { cancel, animate, retry } = useStore()
  const model = getModel(gen.modelId)
  const busy = gen.state === 'queuing' || gen.state === 'generating'
  const failed = gen.state === 'fail' || gen.state === 'cancelled'
  // Failures are worth opening too, now that the inspector can retry them —
  // it is also the only route to a retry for tiles outside the current batch.
  const openable = gen.state === 'success' || failed

  return (
    <div className="fadeup flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => openable && onSelect(gen.id)}
        className={clsx(
          'group relative block w-full overflow-hidden rounded-[3px] border transition-all',
          selected ? 'border-accent' : 'border-line-soft hover:border-ink',
          gen.state === 'success' ? 'cursor-zoom-in' : failed ? 'cursor-pointer' : 'cursor-default',
        )}
        style={{ aspectRatio: aspectOf(gen) }}
      >
        {gen.state === 'success' && gen.mediaUrl ? (
          gen.kind === 'video' ? (
            <VideoTile src={gen.mediaUrl} />
          ) : (
            <img
              src={gen.mediaUrl}
              alt={gen.prompt}
              loading="lazy"
              className="h-full w-full bg-panel-2 object-cover"
            />
          )
        ) : gen.state === 'fail' || gen.state === 'cancelled' ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-panel-2 px-3 text-center">
            <span className="mono text-[10px] uppercase tracking-wide text-accent">
              {gen.state === 'cancelled' ? 'cancelled' : 'failed'}
            </span>
            {gen.failMsg && (
              <span className="line-clamp-3 text-[10px] leading-snug text-ink-faint">
                {gen.failMsg}
              </span>
            )}
          </div>
        ) : (
          <div className="hatch shimmer flex h-full w-full flex-col items-center justify-center gap-2">
            <span className="mono text-[11px] text-ink-dim">
              {/*
                Some models sit on `waiting`/`queuing` for the whole render, so
                key the label off progress rather than state — otherwise a job
                reads "queued" while its bar is at 60%.
              */}
              {gen.progress > 0 ? `rendering ${gen.progress}%` : 'queued'}
            </span>
            <div className="h-[3px] w-2/3 overflow-hidden rounded-full bg-line-soft">
              <div
                className="h-full bg-accent transition-[width] duration-700 ease-out"
                style={{ width: `${Math.max(4, gen.progress)}%` }}
              />
            </div>
          </div>
        )}

        {gen.kind === 'video' && gen.state === 'success' && (
          <span className="mono pointer-events-none absolute bottom-1.5 left-1.5 rounded-[2px] bg-black/65 px-1.5 py-0.5 text-[9px] text-white">
            ▶ {gen.params.duration ?? ''}s
          </span>
        )}
      </button>

      {/* quick actions, only once there's something to act on */}
      {large && gen.state === 'success' && (
        <div className="flex gap-1">
          {gen.kind === 'image' && (
            <Button size="sm" variant="outline" onClick={() => void animate(gen)}>
              Animate
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => onSelect(gen.id)}>
            Inspect
          </Button>
        </div>
      )}

      {/*
        Sits outside the tile button rather than inside it — a button nested in
        a button is invalid HTML and browsers handle the click oddly.
      */}
      {large && failed && (
        <div className="flex gap-1">
          <Button size="sm" variant="outline" onClick={() => void retry(gen.id)}>
            Retry
          </Button>
        </div>
      )}

      {large && busy && (
        <div className="flex items-center gap-1.5">
          <Spinner className="h-3 w-3 text-ink-faint" />
          <span className="mono text-[10px] text-ink-faint">{model?.label}</span>
          <button
            type="button"
            onClick={() => void cancel(gen.id)}
            className="mono ml-auto text-[10px] text-ink-faint hover:text-accent"
          >
            cancel
          </button>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- helpers

/** Reads the aspect ratio out of the params so tiles reserve the right space. */
function aspectOf(gen: Generation): string {
  const raw = gen.params.aspect_ratio
  if (typeof raw === 'string' && raw.includes(':')) {
    const [w, h] = raw.split(':').map(Number)
    if (w > 0 && h > 0) return `${w} / ${h}`
  }
  return gen.kind === 'video' ? '9 / 16' : '1 / 1'
}

function groupByDay(items: Generation[]): [string, Generation[]][] {
  const groups = new Map<string, Generation[]>()
  for (const g of items) {
    const key = dayLabel(g.createdAt)
    const list = groups.get(key)
    if (list) list.push(g)
    else groups.set(key, [g])
  }
  return [...groups.entries()]
}

function dayLabel(ts: number): string {
  const d = new Date(ts)
  const today = new Date()
  const yesterday = new Date(today.getTime() - 86_400_000)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  if (same(d, today)) return 'Earlier today'
  if (same(d, yesterday)) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}
