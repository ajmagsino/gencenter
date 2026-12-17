import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  fmtTime,
  media,
  type Beat,
  type ClonerProject,
  type Shot,
  type StepKey,
  type StepStatus,
} from '../../lib/cloner/types'
import { pending, useClonerProject, type CloneTask, type TaskKind } from '../../lib/cloner/tasks'
import { Empty, Spinner } from '../ui'
import { useClonerNav } from '../../lib/cloner/store'
import { CutEditor } from './CutEditor'

/**
 * Ad Cloner: one proven ad in, your product's version of it out.
 * Reference → Script → Elements → Voiceover → Storyboard → Cut → Media.
 *
 * Buttons queue a task on the local GenCenter server, which runs it through the
 * cloner engine and rewrites the project's project.json; this page re-reads it.
 */

type Ctx = {
  p: ClonerProject
  tasks: CloneTask[]
  canRun: boolean
  run: (kind: TaskKind, payload?: Record<string, unknown>) => void
}

export function AdCloner() {
  const { index, indexError, projectId, refreshIndex } = useClonerNav()
  const [tab, setTab] = useState<StepKey>('reference')
  const [runError, setRunError] = useState<string | null>(null)

  useEffect(() => {
    if (!index) void refreshIndex()
  }, [index, refreshIndex])

  const { project, tasks, error, queue, cancel, canRun } = useClonerProject(projectId)

  const run = (kind: TaskKind, payload: Record<string, unknown> = {}) => {
    setRunError(null)
    queue(kind, payload).catch((e: Error) => setRunError(e.message))
  }

  const err = indexError ?? (project ? null : error)
  const waiting = !!projectId && useClonerNav.getState().pending.includes(projectId) && (!project || project.id !== projectId)
  if (waiting)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-ink-faint">
        <Spinner className="h-4 w-4" />
        <span className="text-[13px] text-ink-dim">Queued. The server starts on the new clone within a few seconds…</span>
        <span className="mono text-[11px]">(if other jobs are running, this one waits its turn)</span>
      </div>
    )
  if (err) return <Empty title="Couldn't load the Ad Cloner" body={err} />
  if (!index || !project || project.id !== projectId)
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-ink-faint">
        <Spinner className="h-4 w-4" />
        <span className="mono text-[12px]">loading project…</span>
      </div>
    )

  const ctx: Ctx = { p: project, tasks, canRun, run }
  return (
    <div className="flex min-w-0 flex-1 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <ProjectHeader p={project} tab={tab} setTab={setTab} />
        {runError && (
          <div className="border-b border-line-soft bg-accent-soft px-5 py-2 text-[12px] text-accent">{runError}</div>
        )}
        <div className="flex-1 overflow-y-auto bg-canvas">
          {project.intake && !project.intake.done ? (
            <IntakeView {...ctx} />
          ) : (
            <>
          {tab === 'reference' && <ReferenceTab p={project} />}
          {tab === 'script' && <ScriptTab {...ctx} />}
          {tab === 'elements' && <ElementsTab {...ctx} />}
          {tab === 'voiceover' && <VoiceoverTab {...ctx} />}
          {tab === 'storyboard' && <StoryboardTab {...ctx} />}
          {tab === 'cut' && <CutEditor {...ctx} />}
          {tab === 'media' && <MediaTab {...ctx} />}
            </>
          )}
        </div>
      </div>
      <SidePanel {...ctx} goTo={setTab} cancel={cancel} />
    </div>
  )
}

// ------------------------------------------------------------------ header

const DOT: Record<StepStatus, string> = {
  done: 'bg-ok',
  review: 'bg-warn',
  ready: 'bg-ink',
  running: 'bg-accent animate-pulse',
  todo: 'bg-line-soft',
}

function ProjectHeader({ p, tab, setTab }: { p: ClonerProject; tab: StepKey; setTab: (k: StepKey) => void }) {
  return (
    <div className="shrink-0 border-b border-line-soft bg-panel">
      <div className="flex items-center gap-3 px-5 pt-4 pb-3">
        {p.shots[1] ? (
          <img src={media(p.id, p.shots[1].first)} alt="" className="h-12 w-[27px] rounded-[2px] object-cover" />
        ) : (
          <div className="h-12 w-[27px] rounded-[2px] bg-panel-2" />
        )}
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold text-ink">{p.title}</div>
          <div className="mono truncate text-[11px] text-ink-faint">
            {p.reference.brand || 'Reference'} · {fmtTime(p.reference.duration)} · {p.reference.shots} shots → {p.product.name}
            {/^https?:/.test(p.reference.source) && (
              <>
                {' · '}
                <a href={p.reference.source} target="_blank" rel="noreferrer" className="underline hover:text-ink">
                  source ad
                </a>
              </>
            )}
          </div>
        </div>
      </div>
      <div className="flex gap-0 overflow-x-auto px-3">
        {p.steps.map((s, i) => (
          <button
            key={s.key}
            type="button"
            title={s.note}
            onClick={() => setTab(s.key)}
            className={clsx(
              'flex items-center gap-2 border-b-2 px-3 py-2.5 text-[13px] whitespace-nowrap transition-colors',
              tab === s.key ? 'border-ink text-ink' : 'border-transparent text-ink-faint hover:text-ink',
            )}
          >
            <span className="mono text-[10px] text-ink-faint">{i + 1}</span>
            <span className={clsx('h-2 w-2 rounded-full', DOT[s.status])} />
            {s.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function StepNote({ p, k }: { p: ClonerProject; k: StepKey }) {
  const s = p.steps.find((x) => x.key === k)
  if (!s) return null
  return (
    <div className="mb-4 flex items-center gap-2 text-[12px] text-ink-dim">
      <span className={clsx('h-2 w-2 shrink-0 rounded-full', DOT[s.status])} />
      <span className="mono shrink-0 text-[10px] tracking-[0.12em] uppercase text-ink-faint">
        {s.status === 'review' ? 'needs review' : s.status}
      </span>
      <span>{s.note}</span>
    </div>
  )
}

function ActionBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[3px] border border-line-soft bg-panel p-2.5">{children}</div>
  )
}

function RunButton({
  onClick,
  busy,
  disabled,
  primary,
  children,
  title,
}: {
  onClick: () => void
  busy?: CloneTask | undefined
  disabled?: boolean
  primary?: boolean
  children: React.ReactNode
  title?: string
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled || !!busy}
      onClick={onClick}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-[3px] px-3 py-1.5 text-[12px] font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40',
        primary ? 'bg-accent text-accent-ink hover:brightness-110' : 'border border-line-soft bg-panel text-ink hover:border-ink',
      )}
    >
      {busy && <Spinner className="h-3 w-3" />}
      {busy ? (busy.progress && busy.status === 'running' ? busy.progress : busy.status === 'queued' ? 'queued…' : 'working…') : children}
    </button>
  )
}


const INTAKE_STAGES: [string, string][] = [
  ['fetch', 'Download the reference'],
  ['shots', 'Find every cut'],
  ['describe', 'Read every shot (AI)'],
  ['transcribe', 'Transcribe the voiceover (exact word times)'],
  ['beats', 'Map the beats (AI)'],
  ['script', 'Write the script (AI copywriter)'],
  ['check', 'Fact-check the script against your product'],
]

function IntakeView({ p, tasks, canRun, run }: Ctx) {
  const it = p.intake!
  const live = tasks.find((t) => t.kind === 'new_project' && (t.status === 'running' || t.status === 'queued'))
  return (
    <div className="mx-auto max-w-[640px] p-8">
      <div className="mb-1 text-[16px] font-semibold text-ink">Reading the reference and writing your script</div>
      <p className="mb-5 text-[12px] text-ink-dim">
        {p.reference.source ? <>From <span className="mono text-[11px] text-ink">{p.reference.source.slice(0, 80)}</span> · </> : null}
        for {p.product.name}. About 10–20 minutes; you can leave this page.
      </p>
      <ol className="flex flex-col gap-1.5">
        {INTAKE_STAGES.map(([k, label]) => {
          const st = it.stages?.[k]
          return (
            <li key={k} className="flex items-center gap-2.5 text-[13px]">
              <span className="w-4 text-center">
                {st?.state === 'done' ? (
                  <span className="text-ok">✓</span>
                ) : st?.state === 'running' ? (
                  <Spinner className="h-3.5 w-3.5 text-accent" />
                ) : st?.state === 'error' ? (
                  <span className="text-accent">✕</span>
                ) : (
                  <span className="text-ink-faint">·</span>
                )}
              </span>
              <span className={clsx(st ? 'text-ink' : 'text-ink-faint')}>{label}</span>
              {st?.note && <span className="mono text-[11px] text-ink-faint">{st.note}</span>}
              {st?.state === 'running' && live?.progress && <span className="text-[11px] text-ink-dim">· {live.progress}</span>}
            </li>
          )
        })}
      </ol>
      {it.error && (
        <div className="mt-5 rounded-[3px] bg-accent-soft p-3 text-[12px] text-accent">
          {it.error}
          {canRun && it.payload && !live && (
            <div className="mt-2">
              <button
                type="button"
                className="rounded-[3px] bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-ink"
                onClick={() => run('new_project', it.payload!)}
              >
                Try again
              </button>
              <span className="ml-2 text-[11px] text-ink-dim">finished steps are kept, so it picks up where it stopped</span>
            </div>
          )}
        </div>
      )}
      {it.stages?.shots?.state === 'done' && (
        <div className="mt-6">
          <div className="label mb-2">The reference</div>
          <video src={media(p.id, p.reference.video)} controls playsInline className="w-[220px] rounded-[3px] border border-line-soft bg-black" />
        </div>
      )}
    </div>
  )
}

// --------------------------------------------------------------- reference

function ReferenceTab({ p }: { p: ClonerProject }) {
  const video = useRef<HTMLVideoElement>(null)
  const [now, setNow] = useState(0)
  const seek = (t: number) => {
    if (!video.current) return
    video.current.currentTime = t + 0.02
    void video.current.play()
  }
  const current = p.shots.find((s) => now >= s.start && now < s.end)?.id
  return (
    <div className="flex gap-5 p-5">
      <div className="sticky top-5 w-[260px] shrink-0 self-start">
        <video
          ref={video}
          src={media(p.id, p.reference.video)}
          controls
          playsInline
          onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
          className="w-full rounded-[3px] border border-line-soft bg-black"
        />
        <p className="mt-2 text-[12px] leading-relaxed text-ink-dim">
          Click any shot to jump the video there. Cuts were found by scene detection, then every shot's first and
          last frame was read by the AI.
        </p>
      </div>
      <div className="min-w-0 flex-1">
        <StepNote p={p} k="reference" />
        {p.beats.map((b) => (
          <div key={b.id} className="mb-6">
            <BeatHeader b={b} />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-2">
              {p.shots
                .filter((s) => s.beat === b.id)
                .map((s) => (
                  <ShotCard key={s.id} p={p} s={s} active={s.id === current} onClick={() => seek(s.start)} />
                ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function BeatHeader({ b }: { b: Beat }) {
  return (
    <div className="mb-2 flex items-baseline gap-2">
      <span className="mono text-[11px] font-semibold text-ink">{b.id}</span>
      <span className="mono rounded-[2px] bg-panel-2 px-1.5 py-0.5 text-[10px] tracking-[0.1em] whitespace-nowrap uppercase text-ink-dim">
        {b.role.replace(/_/g, ' ')}
      </span>
      <span className="mono text-[10px] whitespace-nowrap text-ink-faint">
        {fmtTime(b.start)}–{fmtTime(b.end)}
      </span>
      <span className="truncate text-[12px] text-ink-faint">{b.job}</span>
    </div>
  )
}

function ShotCard({ p, s, active, onClick }: { p: ClonerProject; s: Shot; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'flex gap-2 rounded-[3px] border bg-panel p-1.5 text-left transition-colors',
        active ? 'border-accent' : 'border-line-soft hover:border-ink',
      )}
    >
      <img src={media(p.id, s.first)} alt="" className="h-[88px] w-[50px] rounded-[2px] object-cover" />
      <img src={media(p.id, s.last)} alt="" className="h-[88px] w-[50px] rounded-[2px] object-cover opacity-80" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="mono text-[11px] font-semibold text-ink">{s.id}</span>
          <span className="mono text-[10px] text-ink-faint">{(s.end - s.start).toFixed(1)}s</span>
        </div>
        <div className="mt-0.5 flex flex-wrap gap-1">
          <Tag>{s.shot_type}</Tag>
          {s.transition !== 'none' && <Tag tone="accent">{s.transition}</Tag>}
          {s.same_take && <Tag tone="warn">same take</Tag>}
          {s.missed_cut && <Tag tone="warn">2 scenes</Tag>}
        </div>
        <p className="mt-1 line-clamp-3 text-[11px] leading-snug text-ink-dim">{s.description}</p>
      </div>
    </button>
  )
}

function Tag({ children, tone }: { children: React.ReactNode; tone?: 'accent' | 'warn' | 'ok' }) {
  return (
    <span
      className={clsx(
        'mono rounded-[2px] px-1 py-px text-[9.5px] tracking-[0.06em] uppercase',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'warn' && 'bg-panel-2 text-warn',
        tone === 'ok' && 'bg-panel-2 text-ok',
        !tone && 'bg-panel-2 text-ink-faint',
      )}
    >
      {children}
    </span>
  )
}

// ------------------------------------------------------------------ script

function ScriptTab({ p, tasks, canRun, run }: Ctx) {
  const flagsBy = useMemo(() => {
    const m: Record<string, typeof p.flags> = {}
    for (const f of p.flags) (m[f.where] ??= []).push(f)
    return m
  }, [p.flags])
  const st = p.steps.find((s) => s.key === 'script')
  const approved = st?.status === 'done'
  const busy = pending(tasks, 'approve')
  return (
    <div className="mx-auto max-w-[1100px] p-5">
      <StepNote p={p} k="script" />
      <ActionBar>
        <RunButton
          primary
          disabled={!canRun || approved || st?.status !== 'review'}
          busy={busy && busy.payload.step === 'script' ? busy : undefined}
          onClick={() => run('approve', { step: 'script' })}
        >
          {approved ? '✓ Script approved' : 'Approve script → plan elements + record voices'}
        </RunButton>
        <span className="text-[12px] text-ink-dim">
          To change a line first, edit <span className="mono text-[11px]">script.md</span> in this project's folder
          (data/cloner/projects/{p.id}/), keeping the headings, then approve. Approving plans the cast, renders the location
          plates (a few kie.ai credits each) and records the voice auditions (ElevenLabs).
        </span>
      </ActionBar>
      <div className="mb-4 text-[12px] text-ink-dim">
        Facts come only from your product folder · each beat stays within ±10% of the reference's word count, so the
        pacing holds.
      </div>

      <div className="mb-2 grid grid-cols-[140px_1fr_1fr] gap-3 px-3">
        <div />
        <div className="label">Reference ({p.reference.brand || 'their ad'})</div>
        <div className="label">Ours</div>
      </div>
      {p.beats.map((b) => {
        const ours = b.new_vo || ''
        const n = ours.split(/\s+/).filter(Boolean).length
        const off = Math.abs(n - b.words) / Math.max(b.words, 1) > 0.1
        return (
          <div key={b.id} className="mb-2 grid grid-cols-[140px_1fr_1fr] gap-3 rounded-[3px] border border-line-soft bg-panel p-3">
            <div>
              <div className="mono text-[11px] font-semibold text-ink">{b.id}</div>
              <div className="mono text-[10px] tracking-[0.08em] uppercase text-ink-dim">{b.role.replace(/_/g, ' ')}</div>
              <div className="mono mt-1 text-[10px] text-ink-faint">
                {fmtTime(b.start)}–{fmtTime(b.end)}
              </div>
            </div>
            <div>
              <p className="text-[13px] leading-relaxed text-ink-dim">{b.ref_vo}</p>
              <div className="mono mt-1 text-[10px] text-ink-faint">{b.words} words</div>
            </div>
            <div>
              {ours ? (
                <>
                  <p className="text-[13px] leading-relaxed text-ink">{ours}</p>
                  <div className={clsx('mono mt-1 text-[10px]', off ? 'text-warn' : 'text-ink-faint')}>
                    {n} words{off ? ' · off the ±10% budget' : ''}
                  </div>
                </>
              ) : (
                <p className="text-[12px] text-ink-faint">Shown here once the script is approved. Until then, read script.md.</p>
              )}
              {(flagsBy[b.id] ?? []).map((f, i) => (
                <div key={i} className="mt-1.5 rounded-[2px] bg-accent-soft px-2 py-1 text-[11px] text-accent">
                  ⚑ "{f.quote}": {f.detail}
                </div>
              ))}
            </div>
          </div>
        )
      })}

      {p.hooks.length > 0 && <div className="mt-6 mb-2 label">Hooks: each replaces B01 and runs straight into B02</div>}
      <div className="grid grid-cols-2 gap-2">
        {p.hooks.map((h) => (
          <div key={h.id} className="rounded-[3px] border border-line-soft bg-panel p-3">
            <div className="mono mb-1 text-[11px] font-semibold text-ink">
              {h.id} <span className="font-normal text-ink-faint">· {h.words} words</span>
            </div>
            <p className="text-[13px] leading-relaxed text-ink">{h.text}</p>
            {(flagsBy[h.id] ?? []).map((f, i) => (
              <div key={i} className="mt-1.5 rounded-[2px] bg-accent-soft px-2 py-1 text-[11px] text-accent">
                ⚑ {f.detail}
              </div>
            ))}
          </div>
        ))}
      </div>

      {!approved && p.flags.length > 0 && (
        <div className="mt-6">
          <div className="label mb-2">Fact-check flags ({p.flags.length})</div>
          {p.flags.map((f, i) => (
            <div key={i} className="mb-1.5 rounded-[2px] bg-accent-soft px-2 py-1 text-[11px] text-accent">
              <span className="mono">{f.where}</span> ⚑ "{f.quote}": {f.detail}
            </div>
          ))}
        </div>
      )}

      {p.brief && (
        <details className="mt-6 rounded-[3px] border border-line-soft bg-panel p-3">
          <summary className="cursor-pointer text-[12px] font-medium text-ink">The copywriter's brief</summary>
          <pre className="mt-2 text-[12px] leading-relaxed whitespace-pre-wrap text-ink-dim">{p.brief}</pre>
        </details>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- elements

function ElementsTab({ p, tasks, canRun, run }: Ctx) {
  const [zoom, setZoom] = useState<string | null>(null)
  const done = p.steps.find((s) => s.key === 'elements')?.status === 'done'
  return (
    <div className="p-5">
      <StepNote p={p} k="elements" />
      <ActionBar>
        <RunButton primary disabled={!canRun || done} busy={pending(tasks, 'approve')} onClick={() => run('approve', { step: 'elements' })}>
          {done ? '✓ Elements approved' : 'Approve elements'}
        </RunButton>
        <span className="text-[12px] text-ink-dim">
          Approving unlocks the Storyboard. Pick a voice in the Voiceover tab too: frames and clips need both.
        </span>
      </ActionBar>

      <SectionTitle title="Characters" sub={`${p.cast.length} cast members playing the reference's ${p.cast.reduce((n, c) => n + c.roles.length, 0)} people`} />
      <div className="mb-8 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {[...p.cast]
          .sort((a, b) => Number(b.locked) - Number(a.locked) || b.roles.length - a.roles.length)
          .map((c) => (
            <div key={c.code} className="flex gap-3 rounded-[3px] border border-line-soft bg-panel p-2.5">
              {c.image ? (
                <img src={media(p.id, c.image)} alt="" className="h-[110px] w-[88px] rounded-[2px] object-cover" />
              ) : (
                <div className="flex h-[110px] w-[88px] items-center justify-center rounded-[2px] bg-panel-2 px-1 text-center text-[10px] text-ink-faint">
                  no photo yet
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-ink">{c.name}</div>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {c.new ? <Tag>new character</Tag> : c.locked ? <Tag tone="ok">locked to {p.product.name}</Tag> : <Tag tone="accent">needs a lock</Tag>}
                  {c.roles.length > 3 && <Tag tone="warn">plays {c.roles.length} people</Tag>}
                </div>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {c.roles.map((r) => (
                    <li key={r.char} className="text-[11px] leading-snug text-ink-dim" title={r.why}>
                      <span className="mono text-ink-faint">{r.ref_shots.join(',')}</span> {r.ref_description.slice(0, 70)}
                      {r.ref_description.length > 70 ? '…' : ''}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
      </div>

      <SectionTitle title="Product" sub={p.product.facts} />
      <div className="mb-8 flex gap-2 overflow-x-auto">
        {(p.product.images ?? []).length === 0 && (
          <p className="text-[12px] text-warn">No pack photo in the product folder: add pack.png so frames show your real pack.</p>
        )}
        {(p.product.images ?? []).map((im) => (
          <img key={im} src={media(p.id, im)} alt="" onClick={() => setZoom(im)} className="h-[150px] cursor-zoom-in rounded-[2px] border border-line-soft object-cover" />
        ))}
      </div>

      <SectionTitle title="Locations" sub={`${p.locations.length} empty plates, generated on kie.ai`} />
      <div className="mb-8 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {p.locations.map((l) => (
          <figure key={l.id} className="rounded-[3px] border border-line-soft bg-panel p-1.5" title={l.description}>
            {l.image ? (
              <img src={media(p.id, l.image)} alt="" onClick={() => setZoom(l.image!)} className="aspect-[9/16] w-full cursor-zoom-in rounded-[2px] object-cover" />
            ) : (
              <div className="flex aspect-[9/16] w-full items-center justify-center rounded-[2px] bg-panel-2 px-3 text-center text-[11px] text-ink-faint">
                {l.description.slice(0, 120)}
              </div>
            )}
            <figcaption className="mt-1 text-[11px] leading-snug text-ink">
              <span className="mono text-ink-faint">{l.id}</span> {l.name}
              <div className="mono text-[10px] text-ink-faint">{l.ref_shots.join(' ')}</div>
            </figcaption>
          </figure>
        ))}
      </div>

      <SectionTitle title="Props" sub="up to three that carry the story are rendered; the rest are written into the shot prompts" />
      <div className="mb-8 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {p.props.map((pr) => (
          <figure key={pr.id} className="rounded-[3px] border border-line-soft bg-panel p-1.5" title={pr.description}>
            {pr.image ? (
              <img src={media(p.id, pr.image)} alt="" onClick={() => setZoom(pr.image!)} className="aspect-[9/16] w-full cursor-zoom-in rounded-[2px] object-cover" />
            ) : (
              <div className="flex aspect-[9/16] w-full items-center justify-center rounded-[2px] bg-panel-2 px-3 text-center text-[11px] text-ink-faint">
                {pr.description.slice(0, 120)}
              </div>
            )}
            <figcaption className="mt-1 text-[11px] text-ink">
              <span className="mono text-ink-faint">{pr.id}</span> {pr.name}
            </figcaption>
          </figure>
        ))}
      </div>
      {zoom && <Zoom src={media(p.id, zoom)} onClose={() => setZoom(null)} />}
    </div>
  )
}

function Zoom({ src, onClose }: { src: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80" onClick={onClose}>
      <img src={src} alt="" className="max-h-[90vh] max-w-[90vw] rounded-[3px]" />
    </div>
  )
}

function SectionTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-2 flex items-baseline gap-3">
      <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
      {sub && <span className="text-[12px] text-ink-faint">{sub}</span>}
    </div>
  )
}

// --------------------------------------------------------------- voiceover

function VoiceoverTab({ p, tasks, canRun, run }: Ctx) {
  const ref = p.reference.duration
  const longest = Math.max(ref, ...p.vo.map((o) => o.items[0]?.duration ?? 0))
  const final = p.vo_final
  const busy = pending(tasks, 'pick_voice')
  return (
    <div className="mx-auto max-w-[1100px] p-5">
      <StepNote p={p} k="voiceover" />
      <p className="mb-4 text-[12px] leading-relaxed text-ink-dim">
        Every voice in your config (ElevenLabs), reading the approved script. The reference narrator reads at{' '}
        <b className="text-ink">{p.reference.wpm} words a minute</b>; most voices read 145–160, so a full read can run
        longer than the reference. ×1.2 is the same take sped up without changing pitch. <b className="text-ink">Use this</b>{' '}
        locks the take and times every word exactly, which sets each shot's length in the cut.
      </p>

      <div className="mb-6 rounded-[3px] border border-line-soft bg-panel p-3">
        <div className="label mb-2">Length against the reference</div>
        <LengthBar label={`Reference (${p.reference.brand || 'their ad'})`} d={ref} max={longest} tone="ref" />
        {p.vo.map((o) => (
          <LengthBar key={o.voice + o.speed} label={`${o.voice} · ${o.speed === '1.0' ? 'normal' : '×' + o.speed}`} d={o.items[0]?.duration ?? 0} max={longest} ref_={ref} />
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {p.vo.map((o) => {
          const chosen = final?.voice === o.voice && final?.speed === o.speed
          const mine = busy && busy.payload.voice === o.voice && busy.payload.speed === o.speed ? busy : undefined
          return (
            <div key={o.voice + o.speed} className={clsx('rounded-[3px] border bg-panel p-3', chosen ? 'border-ok' : 'border-line-soft')}>
              <div className="mb-2 flex items-center justify-between">
                <div className="text-[13px] font-semibold text-ink">
                  {o.voice} <span className="font-normal text-ink-faint">· {o.speed === '1.0' ? 'normal speed' : `×${o.speed}`}</span>
                </div>
                {chosen ? (
                  <span className="mono rounded-[3px] border border-ok bg-ok px-2 py-1 text-[11px] text-canvas">✓ in use</span>
                ) : (
                  <RunButton
                    disabled={!canRun || (!!busy && !mine)}
                    busy={mine}
                    onClick={() => run('pick_voice', { voice: o.voice, speed: o.speed })}
                  >
                    Use this
                  </RunButton>
                )}
              </div>
              {o.items.map((it) => (
                <div key={it.file} className="mb-1.5">
                  <div className="mono mb-0.5 flex justify-between text-[10px] text-ink-faint">
                    <span>{it.part}</span>
                    <span>{it.duration.toFixed(1)}s</span>
                  </div>
                  <audio controls preload="none" src={media(p.id, it.file)} className="h-8 w-full" />
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function LengthBar({ label, d, max, tone, ref_ }: { label: string; d: number; max: number; tone?: 'ref'; ref_?: number }) {
  const pct = ref_ ? Math.round(((d - ref_) / ref_) * 100) : 0
  return (
    <div className="mb-1 flex items-center gap-2">
      <div className="w-[170px] shrink-0 truncate text-[11px] text-ink-dim">{label}</div>
      <div className="relative h-3 flex-1 rounded-[2px] bg-panel-2">
        <div className={clsx('h-3 rounded-[2px]', tone === 'ref' ? 'bg-ink' : Math.abs(pct) <= 10 ? 'bg-ok' : 'bg-warn')} style={{ width: `${(d / max) * 100}%` }} />
      </div>
      <div className="mono w-[90px] shrink-0 text-right text-[10px] text-ink-faint">
        {d.toFixed(0)}s{ref_ ? ` (${pct > 0 ? '+' : ''}${pct}%)` : ''}
      </div>
    </div>
  )
}

// -------------------------------------------------------------- storyboard

const CHANGE_TONE: Record<string, 'ok' | 'warn' | 'accent' | undefined> = { keep: 'ok', recast: 'warn', replace: 'accent' }

function StoryboardTab({ p, tasks, canRun, run }: Ctx) {
  const [zoom, setZoom] = useState<string | null>(null)
  const castOf = useMemo(() => {
    const m: Record<string, { code: string; image?: string }> = {}
    for (const c of p.cast) for (const r of c.roles) m[r.char] = { code: c.code, image: c.image }
    return m
  }, [p.cast])
  const loc = useMemo(() => Object.fromEntries(p.locations.map((l) => [l.id, l])), [p.locations])
  const prop = useMemo(() => Object.fromEntries(p.props.map((x) => [x.id, x])), [p.props])
  const st = p.steps.find((s) => s.key === 'storyboard')!
  const elementsDone = p.steps.find((s) => s.key === 'elements')?.status === 'done'
  const made = p.shots.filter((s) => s.frame).length
  const missing = p.shots.filter((s) => !s.frame).map((s) => s.id)
  const counts = p.shots.reduce<Record<string, number>>((m, s) => {
    const k = s.fit?.verdict && s.fit.verdict !== 'fits' ? 'replace' : (s.plan?.change ?? 'keep')
    m[k] = (m[k] ?? 0) + 1
    return m
  }, {})
  const allBusy = pending(tasks, 'frames')
  return (
    <div className="p-5">
      <StepNote p={p} k="storyboard" />
      <ActionBar>
        <RunButton
          primary
          disabled={!canRun || !elementsDone || missing.length === 0}
          busy={allBusy && !Array.isArray(allBusy.payload.shots) ? allBusy : undefined}
          title={!elementsDone ? 'Approve Elements first' : undefined}
          onClick={() => run('frames', made ? { shots: missing } : {})}
        >
          {made ? `Generate the ${missing.length} missing frames` : `Generate all ${p.shots.length} start frames`}
        </RunButton>
        <RunButton
          disabled={!canRun || made === 0 || st.status === 'done'}
          busy={pending(tasks, 'approve')}
          onClick={() => run('approve', { step: 'storyboard' })}
        >
          {st.status === 'done' ? '✓ Storyboard approved' : 'Approve storyboard'}
        </RunButton>
        <span className="text-[12px] text-ink-dim">
          {made}/{p.shots.length} frames · about 8 kie.ai credits each · the AI writes each prompt from the plan below,
          attaching the cast photo, location plate and your pack.
        </span>
      </ActionBar>
      <p className="mb-4 text-[12px] text-ink-dim">
        <span className="mono text-[11px]">
          keep {counts.keep ?? 0} · recast {counts.recast ?? 0} · replace {counts.replace ?? 0}
        </span>{' '}
        · Not right? Type what to change on any shot and press Redo; only that shot is regenerated.
      </p>
      <div className="flex flex-col gap-2">
        {p.shots.map((s) => {
          const pl = s.plan
          const bad = s.fit && s.fit.verdict !== 'fits'
          const change = bad ? 'replace' : (pl?.change ?? 'keep')
          const l = pl?.location ? loc[pl.location] : undefined
          return (
            <div key={s.id} className="grid grid-cols-[64px_62px_1fr_62px_150px] items-start gap-3 rounded-[3px] border border-line-soft bg-panel p-2">
              <div>
                <div className="mono text-[11px] font-semibold text-ink">{s.id}</div>
                <div className="mono text-[10px] text-ink-faint">{(s.end - s.start).toFixed(1)}s</div>
                <div className="mono text-[10px] text-ink-faint">{s.beat}</div>
                <div className="mt-1">
                  <Tag tone={CHANGE_TONE[change]}>{change}</Tag>
                </div>
              </div>
              <img src={media(p.id, s.first)} alt="" title={s.description} className="h-[110px] w-[62px] rounded-[2px] object-cover" />
              <div className="min-w-0">
                <p className="text-[11px] leading-snug text-ink-faint">
                  <span className="label mr-1">ref</span>
                  {s.description}
                </p>
                {bad ? (
                  <p className="mt-1 text-[12px] leading-snug text-accent">
                    <span className="label mr-1 text-accent">new</span>
                    {s.fit!.replacement}
                  </p>
                ) : (
                  pl?.note && <p className="mt-1 text-[12px] leading-snug text-ink">{pl.note}</p>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  {(pl?.characters ?? []).map((ch) => {
                    const c = castOf[ch]
                    return c ? (
                      <span key={ch} className="flex items-center gap-1 rounded-full bg-panel-2 py-0.5 pr-2 pl-0.5">
                        {c.image ? (
                          <img src={media(p.id, c.image)} alt="" className="h-5 w-5 rounded-full object-cover" />
                        ) : (
                          <span className="h-5 w-5 rounded-full bg-line-soft" />
                        )}
                        <span className="mono text-[10px] text-ink-dim">{c.code}</span>
                      </span>
                    ) : null
                  })}
                  {pl?.product && <Tag tone="accent">our product</Tag>}
                  {(pl?.props ?? []).map((x) => (
                    <Tag key={x}>{prop[x]?.name ?? x}</Tag>
                  ))}
                  {pl?.hands && <Tag>hands</Tag>}
                </div>
                {s.frame && <RedoFrame s={s} tasks={tasks} canRun={canRun} run={run} />}
              </div>
              {l?.image ? (
                <img src={media(p.id, l.image)} alt="" title={`${l.id} ${l.name}`} className="h-[110px] w-[62px] rounded-[2px] object-cover" />
              ) : (
                <div />
              )}
              <FrameSlot p={p} s={s} tasks={tasks} onZoom={setZoom} />
            </div>
          )
        })}
      </div>
      {zoom && <Zoom src={media(p.id, zoom)} onClose={() => setZoom(null)} />}
    </div>
  )
}

function FrameSlot({ p, s, tasks, onZoom }: { p: ClonerProject; s: Shot; tasks: CloneTask[]; onZoom: (path: string) => void }) {
  const busy = pending(tasks, 'frames', s.id)
  const clipBusy = pending(tasks, 'clips', s.id)
  return (
    <div className="flex gap-1.5">
      <div className="relative h-[110px] w-[62px] shrink-0">
        {s.frame ? (
          <img
            src={media(p.id, s.frame.image)}
            alt=""
            title={s.frame.prompt}
            onClick={() => onZoom(s.frame!.image)}
            className="h-[110px] w-[62px] cursor-zoom-in rounded-[2px] object-cover"
          />
        ) : (
          <div className="flex h-[110px] w-[62px] items-center justify-center rounded-[2px] border border-dashed border-line-soft text-center text-[9px] leading-tight text-ink-faint">
            start frame
            <br />
            not made yet
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center rounded-[2px] bg-black/50">
            <Spinner className="h-4 w-4 text-white" />
          </div>
        )}
        {s.frame && <span className="mono absolute right-0.5 bottom-0.5 rounded bg-black/60 px-1 text-[9px] text-white">v{s.frame.version}</span>}
      </div>
      <div className="relative h-[110px] w-[62px] shrink-0">
        {s.clip ? (
          <video
            src={media(p.id, s.clip.video)}
            poster={media(p.id, s.clip.poster)}
            muted
            loop
            playsInline
            onMouseEnter={(e) => void e.currentTarget.play()}
            onMouseLeave={(e) => e.currentTarget.pause()}
            className="h-[110px] w-[62px] rounded-[2px] object-cover"
          />
        ) : (
          <div className="flex h-[110px] w-[62px] items-center justify-center rounded-[2px] border border-dashed border-line-soft text-center text-[9px] leading-tight text-ink-faint">
            clip
          </div>
        )}
        {clipBusy && (
          <div className="absolute inset-0 flex items-center justify-center rounded-[2px] bg-black/50">
            <Spinner className="h-4 w-4 text-white" />
          </div>
        )}
      </div>
    </div>
  )
}

function RedoFrame({ s, tasks, canRun, run }: { s: Shot; tasks: CloneTask[]; canRun: boolean; run: Ctx['run'] }) {
  const [note, setNote] = useState('')
  const busy = pending(tasks, 'frames', s.id)
  const clipBusy = pending(tasks, 'clips', s.id)
  return (
    <div className="mt-2 flex items-center gap-1.5">
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="What should change? (optional)"
        className="min-w-0 flex-1 rounded-[3px] border border-line-soft bg-panel-2 px-2 py-1 text-[11px] text-ink focus:border-ink focus:outline-none"
      />
      <RunButton
        disabled={!canRun}
        busy={busy}
        onClick={() => {
          run('frames', { shots: [s.id], ...(note.trim() ? { note: note.trim() } : {}) })
          setNote('')
        }}
      >
        Redo frame
      </RunButton>
      <RunButton disabled={!canRun} busy={clipBusy} onClick={() => run('clips', { shots: [s.id] })}>
        {s.clip ? 'Re-animate' : 'Animate'}
      </RunButton>
    </div>
  )
}

// ------------------------------------------------------------------- media

function MediaTab({ p, tasks, canRun, run }: Ctx) {
  const vf = p.vo_final
  const pk = p.package
  const latestCut = Object.values(p.renders ?? {}).reduce((m, r) => (r.made > m ? r.made : m), '')
  const stale = !!pk?.cuts_made && !!latestCut && latestCut > pk.cuts_made
  return (
    <div className="mx-auto max-w-[900px] p-5">
      <StepNote p={p} k="media" />
      <div className="mb-6 rounded-[4px] border border-line-soft bg-panel p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-[14px] font-semibold text-ink">Editor pack</div>
          {pk && (
            <a className="rounded-[3px] bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-ink" href={media(p.id, pk.zip)} download>
              Download zip · {(pk.size / 1e9 >= 1 ? (pk.size / 1e9).toFixed(2) + ' GB' : Math.round(pk.size / 1e6) + ' MB')}
            </a>
          )}
          <RunButton
            primary={!pk}
            disabled={!canRun || !p.renders}
            busy={pending(tasks, 'package')}
            onClick={() => run('package')}
            title={!p.renders ? 'Assemble the cut first' : undefined}
          >
            {pk ? 'Rebuild the pack' : 'Build the editor pack (zip)'}
          </RunButton>
          {pk && (
            <span className={clsx('text-[11px]', stale ? 'text-warn' : 'text-ink-faint')}>
              {stale ? 'Out of date: the cut changed after this pack was built. Rebuild it.' : `Built ${new Date(pk.made).toLocaleString()}`}
            </span>
          )}
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-ink-dim">
          Everything an editor needs to take it further: every clip and start frame, the assembled cuts (with and without
          captions), the voiceover takes, both music beds, captions as SRT (phrase and word-by-word, timed to the exact
          words), a timeline per hook for DaVinci Resolve / Final Cut (FCPXML, voiceover + music on their tracks), an EDL for
          Premiere, a shot list, the script and a README.
        </p>
        {pk && (
          <div className="mt-2 flex flex-wrap gap-3 text-[12px]">
            <span className="text-ink-faint">Captions only:</span>
            {Object.entries(pk.srt ?? {}).map(([h, f]) => (
              <a key={h} className="underline" href={media(p.id, f)} download>
                {h}.srt
              </a>
            ))}
          </div>
        )}
      </div>
      <SectionTitle title="Cuts" />
      {p.cuts?.length ? (
        <ul className="mb-6 flex flex-col gap-1 text-[13px]">
          {p.cuts.map((c) => (
            <li key={c.hook} className="flex gap-3">
              <span className="w-[80px] text-ink">{c.hook}</span>
              <a className="underline" href={media(p.id, c.captioned)} download>captioned.mp4</a>
              <a className="underline" href={media(p.id, c.clean)} download>clean.mp4</a>
              <span className="mono text-[11px] text-ink-faint">{fmtTime(c.duration)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-6 text-[12px] text-ink-faint">Nothing assembled yet.</p>
      )}
      <SectionTitle title="Voiceover" />
      {vf ? (
        <ul className="mb-6 flex flex-col gap-1 text-[13px]">
          {Object.entries(vf.files).map(([k, f]) => (
            <li key={k} className="flex gap-3">
              <span className="w-[80px] text-ink">{k}</span>
              <a className="underline" href={media(p.id, f)} download>{f.split('/').pop()}</a>
              <span className="mono text-[11px] text-ink-faint">{vf.durations[k]?.toFixed(1)}s</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-6 text-[12px] text-ink-faint">No voice picked yet.</p>
      )}
      <SectionTitle title="Start frames and clips" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(90px,1fr))] gap-2">
        {p.shots
          .filter((s) => s.frame)
          .map((s) => (
            <div key={s.id} className="text-[11px]">
              <a href={media(p.id, s.frame!.full)} download>
                <img src={media(p.id, s.frame!.image)} alt="" className="aspect-[9/16] w-full rounded-[2px] object-cover" />
              </a>
              <div className="mono mt-0.5 flex justify-between text-ink-faint">
                <span>{s.id}</span>
                {s.clip && (
                  <a className="underline" href={media(p.id, s.clip.video)} download>clip</a>
                )}
              </div>
            </div>
          ))}
      </div>
    </div>
  )
}


// -------------------------------------------------------------- side panel

const KIND_LABEL: Record<string, string> = {
  approve: 'Approve',
  pick_voice: 'Voiceover',
  frames: 'Start frames',
  clips: 'Animate',
  cut: 'Assemble cut',
  retime: 'Match shots to words',
  music: 'Music beds',
  review: 'AI review',
  edit: 'AI edit',
  fix: 'Fix flagged shots',
  nudge: 'Nudge cut',
  settings: 'Captions / music',
  resolve: 'Decision done',
  package: 'Editor pack',
  new_project: 'Set up the clone',
  restore: 'Use clip version',
  unpin: 'Release shot',
}

function SidePanel({ p, tasks, canRun, run, goTo, cancel }: Ctx & { goTo: (k: StepKey) => void; cancel: (id: string) => Promise<void> }) {
  const where: Record<string, StepKey> = { locks: 'elements', reuse: 'elements', voice: 'voiceover' }
  const open = p.decisions.filter((d) => !(d.id === 'voice' && p.vo_final))
  return (
    <aside className="w-[290px] shrink-0 overflow-y-auto border-l border-line-soft bg-panel p-4">
      <div className="label mb-2">Activity</div>
      {tasks.length === 0 ? (
        <p className="mb-6 text-[11px] text-ink-faint">Nothing run yet.</p>
      ) : (
        <ul className="mb-6 flex flex-col gap-1.5">
          {tasks.slice(0, 12).map((t) => (
            <li key={t.id} className="rounded-[3px] border border-line-soft p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-ink">
                  {KIND_LABEL[t.kind] ?? t.kind}
                  {Array.isArray(t.payload.shots) && (t.payload.shots as string[]).length <= 3
                    ? ` ${(t.payload.shots as string[]).join(', ')}`
                    : t.kind === 'approve'
                      ? ` ${String(t.payload.step)}`
                      : ''}
                </span>
                <span
                  className={clsx(
                    'mono text-[10px] uppercase',
                    t.status === 'done' && 'text-ok',
                    t.status === 'error' && 'text-accent',
                    (t.status === 'running' || t.status === 'queued') && 'text-warn',
                    t.status === 'cancelled' && 'text-ink-faint',
                  )}
                >
                  {t.status}
                </span>
              </div>
              {(t.status === 'running' || t.status === 'queued') && (
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-ink-dim">
                  <Spinner className="h-3 w-3" />
                  {t.progress ?? 'waiting to start'}
                  {t.status === 'queued' && (
                    <button type="button" className="ml-auto text-[10px] underline" onClick={() => void cancel(t.id)}>
                      cancel
                    </button>
                  )}
                </div>
              )}
              {t.status === 'error' && <div className="mt-1 text-[11px] leading-snug text-accent">{t.error}</div>}
              {t.status === 'done' && t.kind === 'edit' && typeof t.result?.summary === 'string' && (
                <div className="mt-1 text-[11px] leading-snug text-ink-dim">{t.result.summary}</div>
              )}
              {t.status === 'done' && t.kind === 'package' && t.result && (
                <div className="mt-1 text-[11px] text-ink-dim">{String(t.result.mb)} MB zip ready in Media</div>
              )}
              {t.status === 'done' && t.kind === 'review' && t.result && (
                <div className="mt-1 text-[11px] text-ink-dim">{String(t.result.problems)} of {String(t.result.checked)} shots flagged</div>
              )}
              {t.status === 'done' && t.result && typeof t.result.credits === 'number' && (
                <div className="mono mt-0.5 text-[10px] text-ink-faint">{t.result.credits} credits</div>
              )}
              {t.status === 'done' && Array.isArray(t.result?.failed) && (t.result!.failed as string[]).length > 0 && (
                <div className="mt-1 text-[11px] text-accent">{(t.result!.failed as string[]).length} failed: {(t.result!.failed as string[]).join('; ').slice(0, 200)}</div>
              )}
              <div className="mono mt-0.5 text-[10px] text-ink-faint">{new Date(t.created_at).toLocaleTimeString()}</div>
            </li>
          ))}
        </ul>
      )}
      <div className="label mb-2">Needs your decision</div>
      <div className="flex flex-col gap-2">
        {open.map((d) => (
          <div key={d.id} className="rounded-[3px] border border-line-soft p-2.5 hover:border-ink">
            <button type="button" onClick={() => goTo(where[d.id] ?? 'elements')} className="w-full text-left">
              <div className="text-[12px] font-medium text-ink">{d.q}</div>
              <div className="mt-1 text-[11px] leading-snug text-ink-dim">{d.detail}</div>
            </button>
            {canRun && d.id !== 'voice' && (
              <button
                type="button"
                disabled={!!pending(tasks, 'resolve')}
                onClick={() => run('resolve', { decision: d.id })}
                className="mono mt-1.5 text-[10px] text-ink-faint underline hover:text-ink disabled:opacity-40"
              >
                mark done
              </button>
            )}
          </div>
        ))}
        {p.vo_final && (
          <div className="rounded-[3px] border border-ok p-2.5 text-[12px] text-ink">
            ✓ Voice: {p.vo_final.voice} · {p.vo_final.speed === '1.0' ? 'normal' : '×' + p.vo_final.speed} ·{' '}
            {p.vo_final.duration.toFixed(0)}s
          </div>
        )}
      </div>
    </aside>
  )
}
