import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { fmtTime, media, type CaptionCfg, type CaptionChunk, type ClonerProject, type Render, type Segment } from '../../lib/cloner/types'
import { pending, type CloneTask, type TaskKind } from '../../lib/cloner/tasks'
import { Empty, Spinner } from '../ui'

/**
 * The Cut tab: an editor, not a download page. Player with a live caption
 * preview, a timeline (captions · shots · music) you can click and select on,
 * and edits that run on the server: nudge a cut by a word, redo a clip or frame,
 * or describe the change and let the AI work it out.
 */

type Props = {
  p: ClonerProject
  tasks: CloneTask[]
  canRun: boolean
  run: (kind: TaskKind, payload?: Record<string, unknown>) => void
}

const DEFAULT_CAP: CaptionCfg = {
  on: true,
  style: 'bold',
  font: 'Montserrat',
  size: 58,
  height: 0.72,
  highlight: '#FFD400',
  words_per: 3,
}

const STYLES: { v: CaptionCfg['style']; label: string }[] = [
  { v: 'bold', label: 'Bold' },
  { v: 'typewriter', label: 'Typewriter + highlight' },
  { v: 'karaoke', label: 'Karaoke' },
  { v: 'one_word', label: 'One word' },
  { v: 'plain', label: 'Plain (box)' },
]
const FONTS: CaptionCfg['font'][] = ['Montserrat', 'Rubik', 'Rubik Italic', 'Poppins']
const CSS_FONT: Record<string, { family: string; weight: number; italic: boolean }> = {
  Montserrat: { family: 'ACMontserrat', weight: 700, italic: false },
  Rubik: { family: 'ACRubik', weight: 700, italic: false },
  'Rubik Italic': { family: 'ACRubikItalic', weight: 800, italic: true },
  Poppins: { family: 'ACPoppins', weight: 700, italic: false },
}
const FONT_FACES = `
@font-face{font-family:ACMontserrat;src:url(/fonts/montserrat-var.woff2) format('woff2');font-weight:100 900}
@font-face{font-family:ACRubik;src:url(/fonts/rubik-var.woff2) format('woff2');font-weight:300 900}
@font-face{font-family:ACRubikItalic;src:url(/fonts/rubik-italic-var.woff2) format('woff2');font-weight:300 900;font-style:italic}
@font-face{font-family:ACPoppins;src:url(/fonts/poppins-700.woff2) format('woff2');font-weight:700}
`

/** The engine stores Rubik italic as font Rubik + italic: true; the picker shows it as one font. */
function savedCaptions(p: ClonerProject): CaptionCfg {
  const c = { ...(p.timeline?.captions ?? {}) } as Partial<CaptionCfg> & { italic?: boolean; bold?: boolean }
  if (c.font === ('Rubik' as CaptionCfg['font']) && c.italic) c.font = 'Rubik Italic'
  if (!c.style || !STYLES.some((x) => x.v === c.style)) c.style = DEFAULT_CAP.style
  delete c.italic
  delete c.bold
  return { ...DEFAULT_CAP, ...c } as CaptionCfg
}

export function CutEditor({ p, tasks, canRun, run }: Props) {
  const renders = p.renders ?? {}
  const hooks = ['H1', 'H2', 'H3', 'H4'].filter((h) => renders[h])
  const [hook, setHook] = useState('H1')
  const r: Render | undefined = renders[hook] ?? renders.H1
  const video = useRef<HTMLVideoElement>(null)
  const [now, setNow] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [cap, setCap] = useState<CaptionCfg>(savedCaptions(p))
  const [vol, setVol] = useState(p.timeline?.music?.volume ?? 0.15)
  const [ask, setAsk] = useState('')
  const savedCap = JSON.stringify(savedCaptions(p))
  useEffect(() => setCap(JSON.parse(savedCap) as CaptionCfg), [savedCap])

  const busyAny = tasks.find((t) => t.status === 'queued' || t.status === 'running')
  const review = useMemo(() => Object.fromEntries((p.review?.items ?? []).map((x) => [x.shot, x])), [p.review])
  const shots = useMemo(() => Object.fromEntries(p.shots.map((s) => [s.id, s])), [p.shots])
  const flagged = (p.review?.items ?? []).filter((x) => !x.ok)
  const fixable = flagged.filter((x) => x.fix?.kind === 'clip' || x.fix?.kind === 'frame')
  const noClip = p.shots.filter((s) => s.frame && !s.clip).map((s) => s.id)

  if (!r) {
    return (
      <div className="p-5">
        <Toolbar p={p} tasks={tasks} canRun={canRun} run={run} noClip={noClip} />
        <Empty
          title="No cut yet"
          body="Re-time matches every shot to the exact words it plays under (the AI, using exact word timings), then assembles all four hooks. Pick the voiceover first."
        />
      </div>
    )
  }

  const segAt = r.segments.find((g) => now >= g.start && now < g.end)
  const selected = r.segments.find((g) => g.shot === sel) ?? null
  const seek = (t: number) => {
    if (video.current) video.current.currentTime = Math.max(0, Math.min(r.duration - 0.05, t))
    setNow(t)
  }
  const pxPerSec = 9 * zoom
  const width = Math.max(600, r.duration * pxPerSec)
  const changedCap = JSON.stringify(cap) !== savedCap
  const changedVol = Math.abs(vol - (p.timeline?.music?.volume ?? 0.15)) > 0.001

  return (
    <div className="p-5">
      <style>{FONT_FACES}</style>
      <Toolbar p={p} tasks={tasks} canRun={canRun} run={run} noClip={noClip} />
      <div className="flex gap-5">
        {/* ------------------------------------------------ player */}
        <div className="w-[300px] shrink-0">
          <div className="relative overflow-hidden rounded-[4px] border border-line-soft bg-black">
            <video
              ref={video}
              key={r.clean}
              src={media(p.id, r.clean)}
              poster={media(p.id, r.poster)}
              playsInline
              controls
              onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              className="aspect-[9/16] w-full"
            />
            {cap.on && <CaptionOverlay chunks={r.captions} t={now} cfg={cap} />}
          </div>
          <div className="mono mt-1.5 flex justify-between text-[10px] text-ink-faint">
            <span>
              {fmtTime(now)} / {fmtTime(r.duration)}
            </span>
            <span>{segAt?.shot}</span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-ink-faint">
            Captions here are a live preview of your settings. Downloads have them burned in.
          </p>
        </div>

        {/* ------------------------------------------------ right column */}
        <div className="min-w-0 flex-1">
          <div className="mb-3 flex flex-wrap gap-2">
            {hooks.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => {
                  setHook(h)
                  setNow(0)
                }}
                className={clsx(
                  'rounded-[4px] border px-3 py-1.5 text-[13px]',
                  h === hook ? 'border-ink text-ink' : 'border-line-soft text-ink-dim hover:border-ink',
                )}
              >
                {h === 'H1' ? 'Hook 1' : `Hook ${h.slice(1)}`} <span className="mono text-[11px] text-ink-faint">{fmtTime(renders[h].duration)}</span>
              </button>
            ))}
          </div>

          {/* ------------------------------------------- timeline */}
          <div className="rounded-[4px] border border-line-soft bg-panel p-3">
            <div className="mb-2 flex items-center gap-3">
              <span className="text-[14px] font-semibold text-ink">Timeline</span>
              <button
                type="button"
                className="rounded-full border border-line-soft px-2 py-0.5 text-[12px]"
                onClick={() => (playing ? video.current?.pause() : void video.current?.play())}
              >
                {playing ? '❚❚' : '▶'}
              </button>
              <span className="mono text-[11px] text-ink-faint">
                {fmtTime(now)} / {fmtTime(r.duration)} · {r.segments.length} shots
              </span>
              <div className="ml-auto flex items-center gap-1">
                <button type="button" className="rounded border border-line-soft px-2 text-[12px]" onClick={() => setZoom(1)}>
                  Fit
                </button>
                <button type="button" className="rounded border border-line-soft px-2 text-[12px]" onClick={() => setZoom((z) => Math.max(0.5, z / 1.5))}>
                  −
                </button>
                <button type="button" className="rounded border border-line-soft px-2 text-[12px]" onClick={() => setZoom((z) => Math.min(8, z * 1.5))}>
                  +
                </button>
              </div>
            </div>
            <div className="overflow-x-auto pb-2">
              <div
                className="relative"
                style={{ width: width + 80 }}
                onClick={(e) => {
                  const box = (e.currentTarget as HTMLDivElement).getBoundingClientRect()
                  const x = e.clientX - box.left - 80
                  if (x >= 0) seek(x / pxPerSec)
                }}
              >
                <Ruler duration={r.duration} pxPerSec={pxPerSec} />
                <Track label="Captions">
                  {r.captions.map((c, i) => (
                    <div
                      key={i}
                      title={c.words.map((w) => w.w).join(' ')}
                      className={clsx(
                        'absolute top-0 h-full overflow-hidden rounded-[3px] border px-1 text-[10px] leading-[26px] whitespace-nowrap',
                        now >= c.s && now < c.e ? 'border-accent bg-accent-soft text-ink' : 'border-line-soft bg-panel-2 text-ink-dim',
                      )}
                      style={{ left: c.s * pxPerSec, width: Math.max(2, (c.e - c.s) * pxPerSec - 1) }}
                    >
                      {c.words.map((w) => w.w).join(' ')}
                    </div>
                  ))}
                </Track>
                <Track label="Shots" tall>
                  {r.segments.map((g) => {
                    const s = shots[g.shot]
                    const rv = review[g.shot]
                    const bad = (rv && !rv.ok) || g.short_by > 0.3
                    const thumb = s?.clip?.poster ?? s?.frame?.image ?? s?.first
                    return (
                      <button
                        key={g.shot + g.start}
                        type="button"
                        title={`${g.shot} · ${(g.end - g.start).toFixed(1)}s${rv && !rv.ok ? ' · ' + rv.issues.map((x) => x.detail).join('; ') : ''}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          setSel(g.shot)
                          seek(g.start + 0.01)
                        }}
                        className={clsx(
                          'absolute top-0 h-full overflow-hidden rounded-[3px] border-2 bg-cover bg-center',
                          sel === g.shot ? 'border-accent' : bad ? 'border-warn' : 'border-transparent',
                          segAt?.shot === g.shot && 'ring-1 ring-ink',
                        )}
                        style={{
                          left: g.start * pxPerSec,
                          width: Math.max(3, (g.end - g.start) * pxPerSec - 1),
                          backgroundImage: thumb ? `url(${media(p.id, thumb)})` : undefined,
                        }}
                      >
                        <span className="mono absolute top-0.5 left-0.5 rounded bg-black/60 px-0.5 text-[9px] text-white">{g.shot}</span>
                        {bad && <span className="absolute right-0.5 bottom-0.5 text-[10px]">⚠️</span>}
                        {s?.pinned && <span className="absolute bottom-0.5 left-0.5 rounded bg-ok px-0.5 text-[8px] text-canvas">you</span>}
                      </button>
                    )
                  })}
                </Track>
                <Track label="Music">
                  {p.timeline?.music?.tension && r.music_switch != null ? (
                    <>
                      <div
                        className="absolute top-0 h-full rounded-[3px] border border-line-soft bg-panel-2 px-1 text-[10px] leading-[26px] text-ink-dim"
                        style={{ left: 0, width: r.music_switch * pxPerSec - 1 }}
                      >
                        tension
                      </div>
                      <div
                        className="absolute top-0 h-full rounded-[3px] border border-line-soft bg-panel-2 px-1 text-[10px] leading-[26px] text-ink-dim"
                        style={{ left: r.music_switch * pxPerSec, width: (r.duration - r.music_switch) * pxPerSec }}
                      >
                        sales
                      </div>
                    </>
                  ) : (
                    <div className="absolute top-0 left-0 h-full px-1 text-[10px] leading-[26px] text-ink-faint">no music yet</div>
                  )}
                </Track>
                <div className="pointer-events-none absolute top-0 bottom-0 w-px bg-accent" style={{ left: 80 + now * pxPerSec }} />
              </div>
            </div>
          </div>

          {/* ------------------------------------------- selection */}
          <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
            <div className="rounded-[4px] border border-line-soft bg-panel p-3">
              {selected ? (
                <ShotPanel p={p} g={selected} tasks={tasks} canRun={canRun} run={run} issues={review[selected.shot]} />
              ) : (
                <p className="text-[12px] text-ink-faint">Click a shot on the timeline to see its line, nudge its cut, or redo it.</p>
              )}
            </div>

            {/* ----------------------------------------- ask claude */}
            <div className="rounded-[4px] border border-line-soft bg-panel p-3">
              <div className="mb-1.5 text-[13px] font-semibold text-ink">Ask the AI to edit</div>
              <textarea
                value={ask}
                onChange={(e) => setAsk(e.target.value)}
                rows={3}
                placeholder={
                  selected
                    ? `e.g. "${selected.shot} is too short, hold it until the end of the sentence"`
                    : 'e.g. "At 0:07 the man looks like he is talking. Fix it." or "The hook cuts are too slow."'
                }
                className="w-full rounded-[3px] border border-line-soft bg-panel-2 p-2 text-[12px] text-ink focus:border-ink focus:outline-none"
              />
              <div className="mt-1.5 flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canRun || !ask.trim() || !!pending(tasks, 'edit')}
                  onClick={() => {
                    run('edit', { instruction: ask.trim(), hook, shots: selected ? [selected.shot] : [], at: Math.round(now * 10) / 10 })
                    setAsk('')
                  }}
                  className="rounded-[3px] bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-ink disabled:opacity-40"
                >
                  {pending(tasks, 'edit') ? 'The AI is editing…' : 'Send to the AI'}
                </button>
                <span className="text-[11px] text-ink-faint">
                  Sends the playhead ({fmtTime(now)}){selected ? ` and ${selected.shot}` : ''} with your note.
                </span>
              </div>
              {(p.edits ?? []).slice(0, 3).map((e) => (
                <div key={e.at} className="mt-2 border-t border-line-soft pt-2 text-[11px]">
                  <div className="text-ink-dim">“{e.instruction}”</div>
                  <div className="text-ink">→ {e.summary}</div>
                </div>
              ))}
            </div>
          </div>

          {/* ------------------------------------------- review */}
          <div className="mt-3 rounded-[4px] border border-line-soft bg-panel p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-ink">Review</span>
              <Btn disabled={!canRun} busy={pending(tasks, 'review')} onClick={() => run('review')}>
                {p.review ? 'Review again' : 'Have the AI watch every shot'}
              </Btn>
              {fixable.length > 0 && (
                <Btn primary disabled={!canRun} busy={pending(tasks, 'fix')} onClick={() => run('fix')}>
                  Fix the {fixable.length} flagged shots
                </Btn>
              )}
              <span className="text-[11px] text-ink-faint">
                {p.review
                  ? `${flagged.length} of ${p.review.items.length} shots flagged (talking mouths, product, hands, mismatch, text, freezes).`
                  : 'Checks every shot for mouths moving under the narrator, label errors, broken hands, picture/line mismatches and freezes.'}
              </span>
            </div>
            {flagged.length > 0 && (
              <ul className="mt-2 grid grid-cols-1 gap-1 xl:grid-cols-2">
                {flagged.map((x) => (
                  <li key={x.shot}>
                    <button
                      type="button"
                      onClick={() => {
                        setSel(x.shot)
                        const g = r.segments.find((s) => s.shot === x.shot)
                        if (g) seek(g.start + 0.01)
                      }}
                      className="w-full rounded-[3px] border border-line-soft p-1.5 text-left text-[11px] hover:border-ink"
                    >
                      <span className="mono font-semibold text-ink">{x.shot}</span>{' '}
                      <span className="text-ink-dim">{x.issues.map((i) => `${i.type}: ${i.detail}`).join(' · ')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* ------------------------------------------- captions + music */}
          <div className="mt-3 rounded-[4px] border border-line-soft bg-panel p-3">
            <div className="mb-2 flex items-center gap-3">
              <span className="text-[13px] font-semibold text-ink">Captions</span>
              <label className="flex items-center gap-1 text-[12px] text-ink-dim">
                <input type="checkbox" checked={cap.on} onChange={(e) => setCap({ ...cap, on: e.target.checked })} /> on
              </label>
              <select value={cap.style} onChange={(e) => setCap({ ...cap, style: e.target.value as CaptionCfg['style'] })} className="rounded border border-line-soft bg-panel px-1.5 py-1 text-[12px]">
                {STYLES.map((s) => (
                  <option key={s.v} value={s.v}>
                    {s.label}
                  </option>
                ))}
              </select>
              <select value={cap.font} onChange={(e) => setCap({ ...cap, font: e.target.value as CaptionCfg['font'] })} className="rounded border border-line-soft bg-panel px-1.5 py-1 text-[12px]">
                {FONTS.map((f) => (
                  <option key={f} value={f}>
                    {f === 'Rubik Italic' ? 'Rubik ExtraBold Italic' : `${f} Bold`}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-[12px] text-ink-dim">
                highlight <input type="color" value={cap.highlight} onChange={(e) => setCap({ ...cap, highlight: e.target.value })} className="h-5 w-7" />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[12px] text-ink-dim">
              <label className="flex items-center gap-2">
                height
                <input type="range" min={0.4} max={0.92} step={0.01} value={cap.height} onChange={(e) => setCap({ ...cap, height: Number(e.target.value) })} />
                <span className="mono w-8">{Math.round(cap.height * 100)}%</span>
              </label>
              <label className="flex items-center gap-2">
                size
                <input type="range" min={36} max={84} step={2} value={cap.size} onChange={(e) => setCap({ ...cap, size: Number(e.target.value) })} />
                <span className="mono w-6">{cap.size}</span>
              </label>
              <label className="flex items-center gap-2">
                words per line
                <input type="range" min={1} max={6} step={1} value={cap.words_per} onChange={(e) => setCap({ ...cap, words_per: Number(e.target.value) })} />
                <span className="mono w-3">{cap.words_per}</span>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line-soft pt-3">
              <span className="text-[13px] font-semibold text-ink">Music</span>
              <Btn disabled={!canRun || !p.timeline} busy={pending(tasks, 'music')} onClick={() => run('music')}>
                {p.timeline?.music?.tension ? 'New music beds' : 'Generate music (tension → sales)'}
              </Btn>
              <label className="flex items-center gap-2 text-[12px] text-ink-dim">
                volume
                <input type="range" min={0} max={0.5} step={0.01} value={vol} onChange={(e) => setVol(Number(e.target.value))} />
                <span className="mono w-8">{Math.round(vol * 100)}%</span>
              </label>
              {p.timeline?.music?.tension && (
                <span className="text-[11px] text-ink-faint">
                  <a className="underline" href={media(p.id, p.timeline.music.tension)} target="_blank" rel="noreferrer">tension</a> ·{' '}
                  <a className="underline" href={media(p.id, p.timeline.music.sales!)} target="_blank" rel="noreferrer">sales</a> · switches at the product reveal
                </span>
              )}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Btn
                primary
                disabled={!canRun || (!changedCap && !changedVol)}
                busy={pending(tasks, 'settings')}
                onClick={() => run('settings', { captions: cap, music: { volume: vol } })}
              >
                Apply to the downloads
              </Btn>
              <span className="text-[11px] text-ink-faint">
                {changedCap || changedVol ? 'You have unsaved caption/music changes (the player already previews the captions).' : 'Downloads match these settings.'}
              </span>
            </div>
          </div>

          {/* ------------------------------------------- downloads */}
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-[4px] border border-line-soft bg-panel p-3 text-[12px]">
            <span className="text-[13px] font-semibold text-ink">Export</span>
            <a className="rounded-[3px] bg-ink px-3 py-1.5 font-medium text-canvas" href={media(p.id, r.captioned)} download>
              {hook} captioned
            </a>
            <a className="rounded-[3px] border border-line-soft px-3 py-1.5" href={media(p.id, r.clean)} download>
              {hook} clean
            </a>
            {busyAny && (
              <span className="flex items-center gap-1.5 text-ink-faint">
                <Spinner className="h-3 w-3" /> {busyAny.progress ?? busyAny.kind}
              </span>
            )}
          </div>
          {p.timeline?.retime_notes && <p className="mt-2 text-[11px] text-ink-faint">Re-time notes: {p.timeline.retime_notes}</p>}
        </div>
      </div>
    </div>
  )
}

function Toolbar({ p, tasks, canRun, run, noClip }: Props & { noClip: string[] }) {
  const timing = p.vo_final && 'timing' in p.vo_final ? (p.vo_final as { timing?: string }).timing : undefined
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[4px] border border-line-soft bg-panel p-2.5">
      <Btn primary disabled={!canRun || !p.vo_final} busy={pending(tasks, 'retime')} onClick={() => run('retime')}>
        {p.timeline ? 'Re-time from scratch' : 'Match shots to the voiceover'}
      </Btn>
      <Btn disabled={!canRun || !p.timeline} busy={pending(tasks, 'cut')} onClick={() => run('cut')}>
        Re-assemble
      </Btn>
      {noClip.length > 0 && (
        <Btn disabled={!canRun} busy={pending(tasks, 'clips')} onClick={() => run('clips', { shots: noClip })}>
          Animate {noClip.length} shots
        </Btn>
      )}
      <span className="text-[11px] text-ink-faint">
        Every cut lands between words.{' '}
        {timing === 'approximate' ? '⚠️ Word timings are approximate for this voice take.' : 'Word timings are exact (ElevenLabs alignment).'}
      </span>
    </div>
  )
}

function ShotPanel({
  p,
  g,
  tasks,
  canRun,
  run,
  issues,
}: Props & { g: Segment; issues?: { ok: boolean; issues: { type: string; detail: string }[] } }) {
  const s = p.shots.find((x) => x.id === g.shot)!
  const [note, setNote] = useState('')
  const words = useMemo(() => {
    const segs = p.renders?.H1?.segments ?? []
    const h1 = segs.find((x) => x.shot === g.shot)
    return h1 && h1.w0 != null ? `words ${h1.w0}–${h1.w1}` : ''
  }, [p.renders, g.shot])
  const line = useMemo(() => {
    const all = p.renders?.H1?.captions.flatMap((c) => c.words) ?? []
    const h1 = (p.renders?.H1?.segments ?? []).find((x) => x.shot === g.shot)
    if (!h1) return ''
    return all
      .filter((w) => w.s >= h1.start - 0.02 && w.s < h1.end - 0.02)
      .map((w) => w.w)
      .join(' ')
  }, [p.renders, g.shot])
  const nudgeBusy = pending(tasks, 'nudge')
  return (
    <div>
      <div className="mb-1 flex items-baseline gap-2">
        <span className="mono text-[13px] font-semibold text-ink">{g.shot}</span>
        <span className="mono text-[11px] text-ink-faint">
          {fmtTime(g.start)}–{fmtTime(g.end)} · {(g.end - g.start).toFixed(1)}s · {g.source}
          {g.short_by > 0.3 ? ` · clip ${g.short_by.toFixed(1)}s too short (freezes)` : ''}
        </span>
      </div>
      <p className="text-[12px] leading-snug text-ink">“{line}”</p>
      <p className="mt-1 text-[11px] leading-snug text-ink-faint">{s.fit && s.fit.verdict !== 'fits' ? s.fit.replacement : s.description}</p>
      {issues && !issues.ok && (
        <div className="mt-1.5 rounded-[3px] bg-accent-soft px-2 py-1 text-[11px] text-accent">
          {issues.issues.map((x) => `${x.type}: ${x.detail}`).join(' · ')}
        </div>
      )}
      {!g.hook && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px]">
          <span className="text-ink-dim">Cut in:</span>
          <Btn disabled={!canRun} busy={nudgeBusy} onClick={() => run('nudge', { shot: g.shot, by: -1 })}>
            ◀ a word earlier
          </Btn>
          <Btn disabled={!canRun} busy={nudgeBusy} onClick={() => run('nudge', { shot: g.shot, by: 1 })}>
            a word later ▶
          </Btn>
          <span className="mono text-ink-faint">{words}</span>
        </div>
      )}
      <div className="mt-2 flex items-center gap-1.5">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What should change in this shot?"
          className="min-w-0 flex-1 rounded-[3px] border border-line-soft bg-panel-2 px-2 py-1 text-[11px] text-ink focus:border-ink focus:outline-none"
        />
        <Btn disabled={!canRun} busy={pending(tasks, 'clips', g.shot)} onClick={() => run('clips', { shots: [g.shot], ...(note ? { notes: { [g.shot]: note } } : {}) })}>
          Redo clip
        </Btn>
        <Btn disabled={!canRun} busy={pending(tasks, 'frames', g.shot)} onClick={() => run('edit', { instruction: `Redo the start frame of ${g.shot} and re-animate it. ${note}`.trim(), shots: [g.shot] })}>
          Redo frame
        </Btn>
      </div>
      <p className="mt-1 text-[10px] text-ink-faint">Redo clip keeps the start frame and re-animates (~10 min). Redo frame makes a new frame, then re-animates.</p>
      {s.pinned && (
        <div className="mt-2 rounded-[3px] border border-ok/50 px-2 py-1.5 text-[11px] text-ink">
          <b>Your edit</b>: "Fix flagged shots" won't touch this shot, and every redo keeps your direction
          {s.director_notes?.length ? <>: <span className="text-ink-dim">“{s.director_notes.join(' / ')}”</span></> : '.'}{' '}
          <button type="button" className="text-ink-faint underline" disabled={!canRun} onClick={() => run('unpin', { shot: s.id })}>
            release
          </button>
        </div>
      )}
      <Versions p={p} s={s} tasks={tasks} canRun={canRun} run={run} />
    </div>
  )
}

function Versions({ p, s, tasks, canRun, run }: Props & { s: ClonerProject['shots'][number] }) {
  const all = [...(s.clip_history ?? []), ...(s.clip ? [s.clip] : [])]
  const seen = new Set<number>()
  const list = all.filter((c) => (seen.has(c.version) ? false : (seen.add(c.version), true))).sort((a, b) => b.version - a.version)
  if (list.length < 2) return null
  const busy = pending(tasks, 'restore', s.id)
  return (
    <div className="mt-2">
      <div className="mb-1 text-[11px] text-ink-dim">Versions (hover to play, click to use)</div>
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {list.map((c) => {
          const current = s.clip?.version === c.version
          return (
            <button
              key={c.version}
              type="button"
              disabled={!canRun || current || !!busy}
              onClick={() => run('restore', { shot: s.id, version: c.version })}
              title={current ? 'In the cut now' : `Use version ${c.version} in the cut`}
              className={clsx('relative shrink-0 rounded-[3px] border-2', current ? 'border-ok' : 'border-transparent hover:border-ink')}
            >
              <video
                src={media(p.id, c.video)}
                poster={media(p.id, c.poster)}
                muted
                loop
                playsInline
                preload="none"
                onMouseEnter={(e) => void e.currentTarget.play()}
                onMouseLeave={(e) => e.currentTarget.pause()}
                className="h-[96px] w-[54px] rounded-[2px] object-cover"
              />
              <span className="mono absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[9px] text-white">
                v{c.version}
                {current ? ' ✓' : ''}
              </span>
              <span className="mono absolute top-0.5 left-0.5 rounded bg-black/60 px-1 text-[8px] text-white">
                {new Date(c.made).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Ruler({ duration, pxPerSec }: { duration: number; pxPerSec: number }) {
  const step = pxPerSec >= 30 ? 2 : pxPerSec >= 14 ? 5 : 10
  const ticks = []
  for (let t = 0; t <= duration; t += step) ticks.push(t)
  return (
    <div className="relative mb-1 ml-[80px] h-4">
      {ticks.map((t) => (
        <span key={t} className="mono absolute text-[9px] text-ink-faint" style={{ left: t * pxPerSec }}>
          {fmtTime(t).replace(/\.\d$/, '')}
        </span>
      ))}
    </div>
  )
}

function Track({ label, tall, children }: { label: string; tall?: boolean; children: React.ReactNode }) {
  return (
    <div className="mb-1 flex items-center">
      <div className="w-[80px] shrink-0 text-[11px] text-ink-dim">{label}</div>
      <div className={clsx('relative flex-1', tall ? 'h-[54px]' : 'h-[28px]')}>{children}</div>
    </div>
  )
}

function Btn({
  onClick,
  busy,
  disabled,
  primary,
  children,
}: {
  onClick: () => void
  busy?: CloneTask
  disabled?: boolean
  primary?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled || !!busy}
      onClick={onClick}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-[3px] px-2.5 py-1 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-40',
        primary ? 'bg-accent text-accent-ink hover:brightness-110' : 'border border-line-soft bg-panel text-ink hover:border-ink',
      )}
    >
      {busy && <Spinner className="h-3 w-3" />}
      {busy ? (busy.status === 'running' && busy.progress ? busy.progress : busy.status === 'queued' ? 'queued…' : 'working…') : children}
    </button>
  )
}

/** Browser preview of the caption styles the server burns in with libass. */
function CaptionOverlay({ chunks, t, cfg }: { chunks: CaptionChunk[]; t: number; cfg: CaptionCfg }) {
  const c = chunks.find((x) => t >= x.s && t < x.e)
  if (!c) return null
  const f = CSS_FONT[cfg.font] ?? CSS_FONT.Montserrat
  const scale = 300 / 720
  const base: React.CSSProperties = {
    fontFamily: `${f.family}, Montserrat, sans-serif`,
    fontWeight: f.weight,
    fontStyle: f.italic ? 'italic' : 'normal',
    fontSize: (cfg.size + (cfg.style === 'one_word' ? 22 : 0)) * scale,
    lineHeight: 1.15,
    color: '#fff',
    textAlign: 'center',
    WebkitTextStroke: cfg.style === 'plain' ? undefined : `${5 * scale * 1.6}px #000`,
    paintOrder: 'stroke fill',
  }
  const active = c.words.findIndex((w, i) => t >= w.s && (i + 1 >= c.words.length || t < c.words[i + 1].s))
  let words = c.words.map((w) => w.w)
  if (cfg.style === 'one_word') words = [c.words[Math.max(0, active)]?.w.toUpperCase() ?? '']
  if (cfg.style === 'typewriter') words = c.words.slice(0, Math.max(0, active) + 1).map((w) => w.w)
  return (
    <div className="pointer-events-none absolute right-[7%] left-[7%] flex justify-center" style={{ bottom: `${(1 - cfg.height) * 100}%` }}>
      <span style={{ ...base, ...(cfg.style === 'plain' ? { background: 'rgba(0,0,0,.6)', padding: '2px 6px', borderRadius: 4 } : {}) }}>
        {words.map((w, i) => (
          <span key={i} style={(cfg.style === 'karaoke' || cfg.style === 'typewriter') && i === active ? { color: cfg.highlight } : undefined}>
            {w}
            {i < words.length - 1 ? ' ' : ''}
          </span>
        ))}
      </span>
    </div>
  )
}
