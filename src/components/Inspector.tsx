import { useEffect, useMemo } from 'react'
import { useStore } from '../lib/store'
import { getModel } from '../lib/registry'
import type { Generation } from '../lib/types'
import { Button, Label, Section } from './ui'

/**
 * The right-hand drawer. This is where a generation stops being a thumbnail
 * and becomes something you can act on — see exactly what made it, walk its
 * lineage, fork it, or hand it to a video model.
 */
export function Inspector() {
  const { selectedId, generations, select, fork, animate, remove, retry, cancel } = useStore()
  const gen = generations.find((g) => g.id === selectedId)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') select(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [select])

  const lineage = useLineage(gen, generations)
  const children = useMemo(
    () => (gen ? generations.filter((g) => g.parentId === gen.id) : []),
    [gen, generations],
  )

  if (!gen) return null

  const model = getModel(gen.modelId)
  // Neither a failed nor an in-flight generation has media. Rendering the
  // preview anyway gives a broken-image icon, which reads as a bug in the app
  // rather than a render that failed or hasn't finished. Both get real status
  // instead. In-flight matters here because retrying from this panel puts the
  // generation you are looking at straight back into the queue.
  const failed = gen.state === 'fail' || gen.state === 'cancelled'
  const busy = gen.state === 'queuing' || gen.state === 'generating'

  return (
    <aside className="fadeup flex h-full w-[380px] shrink-0 flex-col border-l border-line-soft bg-panel">
      <div className="flex shrink-0 items-center justify-between border-b border-line-soft px-4 py-3">
        <Label>Inspect</Label>
        <button
          type="button"
          onClick={() => select(undefined)}
          className="mono text-[11px] text-ink-faint hover:text-ink"
        >
          esc ×
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* ------------------------------------------------------ preview */}
        <div className="border-b border-line-soft bg-panel-2 p-4">
          {failed ? (
            <div className="flex flex-col items-center gap-2 rounded-[3px] border border-line-soft px-4 py-10 text-center">
              <span className="mono text-[10px] uppercase tracking-wide text-accent">
                {gen.state === 'cancelled' ? 'cancelled' : 'failed'}
              </span>
              {gen.failMsg && (
                <span className="text-[11px] leading-relaxed text-ink-faint">{gen.failMsg}</span>
              )}
            </div>
          ) : busy ? (
            <div className="hatch shimmer flex flex-col items-center justify-center gap-2 rounded-[3px] border border-line-soft px-4 py-10">
              <span className="mono text-[11px] text-ink-dim">
                {gen.progress > 0 ? `rendering ${gen.progress}%` : 'queued'}
              </span>
              <div className="h-[3px] w-2/3 overflow-hidden rounded-full bg-line-soft">
                <div
                  className="h-full bg-accent transition-[width] duration-700 ease-out"
                  style={{ width: `${Math.max(4, gen.progress)}%` }}
                />
              </div>
            </div>
          ) : gen.kind === 'video' ? (
            <video
              src={gen.mediaUrl}
              controls
              loop
              playsInline
              className="w-full rounded-[3px] border border-line-soft bg-black"
            />
          ) : (
            <img
              src={gen.mediaUrl}
              alt={gen.prompt}
              className="w-full rounded-[3px] border border-line-soft"
            />
          )}
        </div>

        {/* ------------------------------------------------------ actions */}
        <div className="grid grid-cols-2 gap-1.5 border-b border-line-soft p-4">
          {/*
            A failed generation has nothing to download, animate or fork from.
            Offering those would be offering dead buttons, so failures get the
            two actions that mean something: run it again, or throw it away.
          */}
          {failed ? (
            <Button variant="primary" onClick={() => void retry(gen.id)}>
              Retry
            </Button>
          ) : busy ? (
            // Nothing to download or fork yet; offering those would be dead
            // buttons for however long the render takes.
            <Button variant="outline" onClick={() => void cancel(gen.id)}>
              Cancel
            </Button>
          ) : (
            <>
              <Button variant="primary" onClick={() => downloadMedia(gen)}>
                Download
              </Button>
              {gen.kind === 'image' ? (
                <Button variant="outline" onClick={() => void animate(gen)}>
                  Animate →
                </Button>
              ) : (
                <Button variant="outline" onClick={() => fork(gen)}>
                  Fork
                </Button>
              )}
              {gen.kind === 'image' && (
                <Button variant="outline" onClick={() => fork(gen)}>
                  Fork settings
                </Button>
              )}
            </>
          )}
          <Button variant="danger" onClick={() => void remove(gen.id)}>
            Delete
          </Button>
        </div>

        {gen.failMsg && gen.state === 'success' && (
          <div className="border-b border-line-soft bg-warn/10 px-4 py-2.5">
            <p className="text-[11px] leading-relaxed text-warn">{gen.failMsg}</p>
          </div>
        )}

        <div className="flex flex-col gap-5 p-4">
          {/* ---------------------------------------------------- lineage */}
          {(lineage.length > 1 || children.length > 0) && (
            <Section label="Lineage">
              <div className="flex flex-col gap-1">
                {lineage.map((step, i) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => select(step.id)}
                    className="flex items-center gap-2 rounded-[3px] px-1.5 py-1 text-left hover:bg-panel-2"
                  >
                    <span className="mono w-4 shrink-0 text-[10px] text-ink-faint">
                      {i === 0 ? '┌' : '└'}
                    </span>
                    <span className="h-7 w-7 shrink-0 overflow-hidden rounded-[2px] border border-line-soft">
                      {step.mediaUrl && step.kind === 'image' ? (
                        <img src={step.mediaUrl} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span className="hatch block h-full w-full" />
                      )}
                    </span>
                    <span className="truncate text-[11px] text-ink-dim">
                      {getModel(step.modelId)?.label ?? step.modelId}
                    </span>
                    {step.id === gen.id && (
                      <span className="mono ml-auto text-[9px] text-accent">current</span>
                    )}
                  </button>
                ))}
                {children.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => select(c.id)}
                    className="flex items-center gap-2 rounded-[3px] px-1.5 py-1 text-left hover:bg-panel-2"
                  >
                    <span className="mono w-4 shrink-0 text-[10px] text-ink-faint">└</span>
                    <span className="h-7 w-7 shrink-0 overflow-hidden rounded-[2px] border border-line-soft">
                      <span className="hatch block h-full w-full" />
                    </span>
                    <span className="truncate text-[11px] text-ink-dim">
                      {getModel(c.modelId)?.label ?? c.modelId}
                    </span>
                  </button>
                ))}
              </div>
            </Section>
          )}

          {/* ----------------------------------------------------- prompt */}
          <Section label="Prompt">
            <p className="rounded-[3px] border border-line-soft bg-panel-2 p-2.5 text-[12px] leading-relaxed text-ink">
              {gen.prompt || <span className="text-ink-faint">— none —</span>}
            </p>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(gen.prompt)}
              className="mono self-start text-[10px] text-ink-faint hover:text-ink"
            >
              copy prompt
            </button>
          </Section>

          {/* -------------------------------------------------- parameters */}
          <Section label="Parameters">
            <dl className="flex flex-col gap-0">
              <Row k="Model" v={`${model?.label ?? gen.modelId} · ${model?.vendor ?? ''}`} />
              {Object.entries(gen.params)
                .filter(([k, v]) => k !== 'prompt' && v !== undefined && v !== '')
                .map(([k, v]) => (
                  <Row key={k} k={k} v={formatValue(v)} />
                ))}
            </dl>
          </Section>

          {/* ------------------------------------------------------- meta */}
          <Section label="Run">
            <dl className="flex flex-col gap-0">
              {gen.creditsConsumed !== undefined && (
                <Row k="credits" v={gen.creditsConsumed.toLocaleString()} />
              )}
              <Row k="created" v={new Date(gen.createdAt).toLocaleString()} />
              {gen.completedAt && (
                <Row
                  k="took"
                  v={`${Math.round((gen.completedAt - gen.createdAt) / 1000)}s`}
                />
              )}
              {gen.taskId && <Row k="task" v={gen.taskId} mono />}
            </dl>
          </Section>
        </div>
      </div>
    </aside>
  )
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line-soft py-1.5 last:border-0">
      <dt className="mono shrink-0 text-[10px] tracking-wide text-ink-faint">{k}</dt>
      <dd
        className={`max-w-[62%] truncate text-right text-[11px] text-ink ${mono ? 'mono' : ''}`}
        title={v}
      >
        {v}
      </dd>
    </div>
  )
}

/** Walks parentId up to the root so the drawer can show the full chain. */
function useLineage(gen: Generation | undefined, all: Generation[]): Generation[] {
  return useMemo(() => {
    if (!gen) return []
    const chain: Generation[] = [gen]
    const seen = new Set([gen.id])
    let cursor = gen
    while (cursor.parentId && !seen.has(cursor.parentId)) {
      const parent = all.find((g) => g.id === cursor.parentId)
      if (!parent) break
      chain.unshift(parent)
      seen.add(parent.id)
      cursor = parent
    }
    return chain
  }, [gen, all])
}

function formatValue(v: unknown): string {
  if (Array.isArray(v)) return `${v.length} file${v.length === 1 ? '' : 's'}`
  if (typeof v === 'boolean') return v ? 'on' : 'off'
  return String(v)
}

async function downloadMedia(gen: Generation) {
  const url = gen.mediaUrl ?? gen.sourceUrl
  if (!url) return
  const ext = gen.kind === 'video' ? 'mp4' : gen.mimeType?.includes('png') ? 'png' : 'jpg'
  const name = `${slug(gen.prompt) || 'generation'}-${gen.id.slice(0, 6)}.${ext}`

  try {
    const blob = await (await fetch(url)).blob()
    const objectUrl = URL.createObjectURL(blob)
    triggerDownload(objectUrl, name)
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000)
  } catch {
    // Cross-origin block — fall back to opening it, which still lets the
    // user save manually rather than failing silently.
    window.open(url, '_blank', 'noopener')
  }
}

function triggerDownload(href: string, name: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
}
