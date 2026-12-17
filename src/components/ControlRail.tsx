import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { useStore, type RailMode } from '../lib/store'
import { ProjectsRail } from './cloner/ProjectsRail'
import { estimateCredits, getModel, modelsFor, visibleFields } from '../lib/registry'
import { FieldRenderer } from './FieldRenderer'
import { Button, Chip, Label, Section, Spinner, Toggle } from './ui'

const RAIL_MODES: { value: RailMode; label: string }[] = [
  { value: 'image', label: 'Image' },
  { value: 'video', label: 'Video' },
  { value: 'cloner', label: 'Ad Cloner' },
]

export function ControlRail() {
  const {
    kind,
    modelId,
    values,
    refs,
    variations,
    submitting,
    errors,
    presets,
    credits,
    railMode,
    setRailMode,
    setModel,
    setValue,
    setVariations,
    addFiles,
    removeRef,
    generate,
    savePreset,
    applyPreset,
    deletePreset,
  } = useStore()

  const model = getModel(modelId)
  // The Ad Cloner replaces the composer: it has its own steps and buttons.
  const customRail = railMode === 'cloner'
  const clonerActive = customRail
  const models = useMemo(() => modelsFor(kind), [kind])
  const [savingPreset, setSavingPreset] = useState(false)
  const [presetName, setPresetName] = useState('')

  // ⌘↵ / Ctrl+↵ fires a generation from anywhere, including the prompt box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        void generate()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [generate])

  if (!model) return null

  const perRun = estimateCredits(model, values)
  const estimate = perRun * variations

  // Length of the longest attached audio reference, if any.
  const audioLength = visibleFields(model, values)
    .filter((f) => f.type === 'files' && f.accept === 'audio')
    .flatMap((f) => refs[f.key] ?? [])
    .map((r) => r.durationSeconds)
    .filter((d): d is number => typeof d === 'number' && d > 0)
    .reduce<number | undefined>((max, d) => (max === undefined || d > max ? d : max), undefined)
  const overBudget = credits !== undefined && estimate > credits
  const relevantPresets = presets.filter((p) => p.kind === kind)

  return (
    <aside className="flex h-full w-[340px] shrink-0 flex-col border-r border-line-soft bg-panel">
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col gap-5">
          {/* ---------------------------------------------------- output */}
          <Section label="Output">
            <Toggle
              value={railMode}
              onChange={(v) => setRailMode(v as RailMode)}
              options={RAIL_MODES}
            />
          </Section>

          {clonerActive && <ProjectsRail />}
          {clonerActive && (
            <div className="flex flex-col gap-3 text-[12px] leading-relaxed text-ink-dim">
              <p>
                <b className="font-medium text-ink">Ad Cloner:</b> drop in a proven video ad and get your
                version of it for your product, shot for shot, at the same pace.
              </p>
              <ol className="flex list-decimal flex-col gap-1 pl-4">
                <li><b className="text-ink">Reference</b>: the ad split into shots and beats</li>
                <li><b className="text-ink">Script</b>: the AI copywriter rewrites every beat for your product</li>
                <li><b className="text-ink">Elements</b>: cast, locations, props, product</li>
                <li><b className="text-ink">Voiceover</b>: voice and pace</li>
                <li><b className="text-ink">Storyboard</b>: a start frame for every shot</li>
                <li><b className="text-ink">Cut</b>: clips, music, captions</li>
                <li><b className="text-ink">Media</b>: downloads</li>
              </ol>
              <p className="text-ink-faint">
                Amber steps wait for your review before anything is spent on the next one.
              </p>
            </div>
          )}
          {!customRail && (
           <>
          {/* ----------------------------------------------------- model */}
          <Section label="Model">
            <select
              value={modelId}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-[3px] border border-line-soft bg-panel px-2.5 py-2 text-[13px] focus:border-ink focus:outline-none"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id} disabled={!!m.unavailable}>
                  {m.label} · {m.vendor}
                  {m.unavailable ? ' (unavailable)' : ''}
                </option>
              ))}
            </select>

            <p className="text-[11px] leading-relaxed text-ink-dim">{model.blurb}</p>

            <div className="flex flex-wrap gap-1">
              {model.tags.map((t) => (
                <span
                  key={t}
                  className="mono rounded-[2px] bg-panel-2 px-1.5 py-0.5 text-[9px] tracking-wide text-ink-faint"
                >
                  {t}
                </span>
              ))}
            </div>

            {model.unavailable && (
              <p className="rounded-[3px] border border-warn/40 bg-warn/10 px-2 py-1.5 text-[11px] leading-relaxed text-warn">
                {model.unavailable}
              </p>
            )}
          </Section>

          {/* --------------------------------------------------- presets */}
          {relevantPresets.length > 0 && (
            <Section label="Presets">
              <div className="flex flex-wrap gap-1">
                {relevantPresets.map((p) => (
                  <span key={p.id} className="group relative">
                    <Chip onClick={() => applyPreset(p)} title={`${p.modelId}`}>
                      {p.name}
                    </Chip>
                    <button
                      type="button"
                      onClick={() => void deletePreset(p.id)}
                      className="absolute -top-1 -right-1 hidden h-3.5 w-3.5 items-center justify-center rounded-full bg-ink text-[9px] leading-none text-canvas group-hover:flex"
                      aria-label={`Delete ${p.name}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </Section>
          )}

          {/* --------------------------- the model's own fields, in order */}
          {visibleFields(model, values).map((f) => (
            <div key={f.key} className="flex flex-col gap-1.5">
              <FieldRenderer
                field={f}
                values={values}
                refs={refs[f.key] ?? []}
                onChange={setValue}
                onAddFiles={(key, files) => void addFiles(key, files)}
                onRemoveRef={removeRef}
              />
              {/*
                Asking for more seconds than the voiceover runs pads silence
                onto the front of the clip, so the duration is snapped down to
                the audio. Say so rather than moving the slider invisibly.
              */}
              {f.key === 'duration' && audioLength !== undefined && (
                <p className="rounded-[3px] border border-line-soft bg-panel-2 px-2 py-1.5 text-[11px] leading-relaxed text-ink-dim">
                  Matched to your {audioLength.toFixed(1)}s audio. Going longer pads silence onto
                  the front of the clip.
                </p>
              )}
            </div>
          ))}

          {/* ------------------------------------------------ variations */}
          {model.maxVariations > 1 && (
            <Section
              label="Variations"
              hint={`${model.maxVariations} max · ${variations} task${variations > 1 ? 's' : ''}`}
            >
              <div className="flex flex-wrap gap-1">
                {Array.from({ length: model.maxVariations }, (_, i) => i + 1).map((n) => (
                  <Chip key={n} active={variations === n} onClick={() => setVariations(n)}>
                    {n}
                  </Chip>
                ))}
              </div>
              {variations > 1 && (
                <p className="text-[11px] leading-relaxed text-ink-faint">
                  kie.ai returns one asset per task, so this submits {variations} separate jobs.
                </p>
              )}
            </Section>
          )}

          {/* -------------------------------------------- save as preset */}
          <div className="border-t border-line-soft pt-4">
            {savingPreset ? (
              <div className="flex flex-col gap-2">
                <input
                  autoFocus
                  value={presetName}
                  placeholder="Preset name…"
                  onChange={(e) => setPresetName(e.target.value)}
                  className="w-full rounded-[3px] border border-line-soft bg-panel px-2.5 py-1.5 text-[12px] focus:border-ink focus:outline-none"
                />
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!presetName.trim()}
                    onClick={async () => {
                      await savePreset(presetName.trim(), true)
                      setPresetName('')
                      setSavingPreset(false)
                    }}
                  >
                    Save preset
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSavingPreset(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setSavingPreset(true)}>
                + Save these settings as a preset
              </Button>
            )}
          </div>
           </>
          )}
        </div>
      </div>

      {/* -------------------------------------------------------- footer */}
      {/* Hidden in the Ad Cloner, which has its own buttons. */}
      {!customRail && (
      <div className="shrink-0 border-t border-line-soft bg-panel-2 px-4 py-3">
        {errors.length > 0 && (
          <ul className="mb-2.5 flex flex-col gap-1">
            {errors.map((e) => (
              <li key={e} className="text-[11px] leading-snug text-accent">
                {e}
              </li>
            ))}
          </ul>
        )}

        <div className="mb-2.5 flex items-baseline justify-between">
          <Label>
            Est. {variations} × {perRun}
          </Label>
          <span
            className={clsx(
              'mono text-[12px]',
              overBudget ? 'text-accent' : 'text-ink',
            )}
          >
            ~{estimate.toLocaleString()} credits
          </span>
        </div>

        <Button
          variant="primary"
          disabled={submitting || !!model.unavailable}
          onClick={() => void generate()}
          className="w-full py-2.5 text-[13px] font-semibold tracking-[0.1em] uppercase"
        >
          {submitting ? (
            <>
              <Spinner className="h-3.5 w-3.5" /> Submitting
            </>
          ) : (
            <>
              Generate <span className="mono ml-1 opacity-60">⌘↵</span>
            </>
          )}
        </Button>
      </div>
      )}
    </aside>
  )
}
