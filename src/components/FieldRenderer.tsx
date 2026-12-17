import { useRef, useState } from 'react'
import clsx from 'clsx'
import type { AssetRef, FieldDef, Values } from '../lib/types'
import { Chip, Field, Spinner } from './ui'

/**
 * Renders one control from its schema definition.
 *
 * This is the piece that makes the model registry work — the rail has no
 * per-model code, it just walks `model.fields` and calls this.
 */
export function FieldRenderer({
  field,
  values,
  refs,
  onChange,
  onAddFiles,
  onRemoveRef,
}: {
  field: FieldDef
  values: Values
  refs: AssetRef[]
  onChange: (key: string, value: Values[string]) => void
  onAddFiles: (key: string, files: File[]) => void
  onRemoveRef: (key: string, refId: string) => void
}) {
  switch (field.type) {
    case 'textarea': {
      const value = String(values[field.key] ?? '')
      const over = field.maxLength ? value.length > field.maxLength : false
      return (
        <Field
          label={field.label}
          hint={
            field.maxLength && value.length > field.maxLength * 0.6
              ? `${value.length.toLocaleString()} / ${field.maxLength.toLocaleString()}`
              : field.hint
          }
          error={over ? `Over the ${field.maxLength!.toLocaleString()} character limit` : undefined}
        >
          <textarea
            value={value}
            rows={field.rows ?? 4}
            placeholder={field.placeholder}
            onChange={(e) => onChange(field.key, e.target.value)}
            className={clsx(
              'w-full rounded-[3px] border bg-panel px-2.5 py-2 text-[13px] leading-relaxed',
              'placeholder:text-ink-faint focus:outline-none',
              over ? 'border-accent' : 'border-line-soft focus:border-ink',
            )}
          />
        </Field>
      )
    }

    case 'enum': {
      const value = values[field.key]
      if (field.layout === 'select' || field.values.length > 12) {
        return (
          <Field label={field.label} hint={field.hint}>
            <select
              value={String(value ?? '')}
              onChange={(e) => onChange(field.key, e.target.value)}
              className="mono w-full rounded-[3px] border border-line-soft bg-panel px-2.5 py-2 text-[12px] focus:border-ink focus:outline-none"
            >
              {field.values.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
        )
      }
      return (
        <Field label={field.label} hint={field.hint}>
          <div className="flex flex-wrap gap-1">
            {field.values.map((v) => {
              // A model can rule out combinations (e.g. 1:1 can't be 4K).
              const blocked = field.constrain?.(values, v) ?? null
              return (
                <Chip
                  key={v}
                  active={value === v}
                  disabled={!!blocked}
                  title={blocked ?? undefined}
                  onClick={() => onChange(field.key, v)}
                >
                  {v}
                </Chip>
              )
            })}
          </div>
        </Field>
      )
    }

    case 'number': {
      const value = Number(values[field.key] ?? field.default ?? field.min)
      const isSlider = field.max - field.min > 3
      return (
        <Field label={field.label} hint={field.hint}>
          {isSlider ? (
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={field.min}
                max={field.max}
                step={field.step ?? 1}
                value={value}
                onChange={(e) => onChange(field.key, Number(e.target.value))}
                className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-line-soft accent-[var(--accent)]"
              />
              <span className="mono w-12 shrink-0 text-right text-[12px] text-ink">
                {value}
                {field.unit ?? ''}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1">
              {rangeValues(field.min, field.max, field.step ?? 1).map((n) => (
                <Chip key={n} active={value === n} onClick={() => onChange(field.key, n)}>
                  {n}
                  {field.unit ?? ''}
                </Chip>
              ))}
            </div>
          )}
        </Field>
      )
    }

    case 'bool': {
      const value = Boolean(values[field.key] ?? field.default ?? false)
      return (
        <button
          type="button"
          onClick={() => onChange(field.key, !value)}
          className="group flex items-center justify-between gap-3 rounded-[3px] py-1 text-left"
        >
          <span className="flex flex-col">
            <span className="text-[12px] text-ink">{field.label}</span>
            {field.hint && <span className="text-[11px] text-ink-faint">{field.hint}</span>}
          </span>
          <span
            className={clsx(
              'relative h-[18px] w-8 shrink-0 rounded-full transition-colors',
              value ? 'bg-accent' : 'bg-line-soft',
            )}
          >
            <span
              className={clsx(
                'absolute top-[2px] h-[14px] w-[14px] rounded-full bg-panel transition-all',
                value ? 'left-[16px]' : 'left-[2px]',
              )}
            />
          </span>
        </button>
      )
    }

    case 'files':
      return (
        <Dropzone
          field={field}
          refs={refs}
          onAdd={(files) => onAddFiles(field.key, files)}
          onRemove={(id) => onRemoveRef(field.key, id)}
        />
      )
  }
}

// ---------------------------------------------------------------- dropzone

function Dropzone({
  field,
  refs,
  onAdd,
  onRemove,
}: {
  field: Extract<FieldDef, { type: 'files' }>
  refs: AssetRef[]
  onAdd: (files: File[]) => void
  onRemove: (id: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const full = refs.length >= field.max
  const accept =
    field.accept === 'image' ? 'image/*' : field.accept === 'audio' ? 'audio/*' : 'video/*'

  return (
    <Field
      label={field.label}
      hint={field.hint ?? (field.max > 1 ? `${refs.length} / ${field.max}` : undefined)}
    >
      <div className="flex flex-col gap-1.5">
        {refs.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {refs.map((r) => (
              <RefThumb key={r.id} asset={r} kind={field.accept} onRemove={() => onRemove(r.id)} />
            ))}
          </div>
        )}

        {!full && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              onAdd(Array.from(e.dataTransfer.files))
            }}
            className={clsx(
              'flex w-full items-center gap-2.5 rounded-[3px] border border-dashed px-2.5 py-2.5 text-left transition-colors',
              over ? 'border-accent bg-accent-soft' : 'border-line-soft hover:border-ink',
            )}
          >
            <span className="hatch h-8 w-8 shrink-0 rounded-[2px] border border-line-soft" />
            <span className="flex flex-col">
              <span className="text-[12px] text-ink">
                {refs.length ? 'Add another' : `Drop ${field.accept}`}
              </span>
              <span className="text-[11px] text-ink-faint">or click to browse</span>
            </span>
          </button>
        )}

        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={field.max > 1}
          hidden
          onChange={(e) => {
            onAdd(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
      </div>
    </Field>
  )
}

function RefThumb({
  asset,
  kind,
  onRemove,
}: {
  asset: AssetRef
  kind: 'image' | 'audio' | 'video'
  onRemove: () => void
}) {
  return (
    <div
      className={clsx(
        'group relative h-14 w-14 overflow-hidden rounded-[2px] border',
        asset.error ? 'border-accent' : 'border-line-soft',
      )}
      title={asset.error ?? asset.name}
    >
      {kind === 'image' && asset.previewUrl ? (
        <img src={asset.previewUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 bg-panel-2">
          <span className="mono text-[9px] uppercase text-ink-faint">{kind}</span>
          {asset.durationSeconds !== undefined && (
            <span className="mono text-[10px] text-ink">{asset.durationSeconds.toFixed(1)}s</span>
          )}
        </div>
      )}

      {asset.uploading && (
        <div className="absolute inset-0 flex items-center justify-center bg-panel/75">
          <Spinner className="h-4 w-4 text-ink-dim" />
        </div>
      )}

      {asset.error && (
        <div className="absolute inset-x-0 bottom-0 bg-accent px-1 py-0.5">
          <span className="mono text-[8px] text-accent-ink">failed</span>
        </div>
      )}

      <button
        type="button"
        onClick={onRemove}
        className="absolute top-0.5 right-0.5 hidden h-4 w-4 items-center justify-center rounded-full bg-ink text-[10px] leading-none text-canvas group-hover:flex"
        aria-label="Remove"
      >
        ×
      </button>
    </div>
  )
}

function rangeValues(min: number, max: number, step: number): number[] {
  const out: number[] = []
  for (let n = min; n <= max; n += step) out.push(Number(n.toFixed(2)))
  return out
}
