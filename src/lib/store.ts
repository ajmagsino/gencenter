import { create } from 'zustand'
import type {
  AssetRef,
  Batch,
  Generation,
  OutputKind,
  Preset,
  SubmitSpec,
  Values,
} from './types'
import {
  DEFAULT_MODEL,
  animateTargetField,
  defaultValues,
  getModel,
  modelsFor,
  validate,
} from './registry'
import { JobEngine } from './jobs'
import { createTask, getCredits, KieError } from './kie'
import type { StorageAdapter } from './storage/types'
import { ServerAdapter } from './storage/server'

const LS = {
  theme: 'gencenter.theme',
} as const

export type Theme = 'light' | 'dark'

/** What the left rail shows: the image or video composer, or the Ad Cloner. */
export type RailMode = 'image' | 'video' | 'cloner'

/**
 * How long any single boot step may stall before we give up and show the app
 * with an error instead of a spinner.
 */
const BOOT_TIMEOUT_MS = 15_000
/** Generations loaded before the app is shown; the rest backfill after boot. */
const BOOT_PAGE = 100
/** Total generations kept in the library view (the old single-request cap). */
const LIBRARY_LIMIT = 500

/** Module-level so it survives React re-renders and StrictMode remounts. */
let booting = false

interface State {
  // ---- boot
  ready: boolean
  bootError?: string
  storage?: StorageAdapter
  engine?: JobEngine

  // ---- account
  credits?: number

  // ---- composer
  /** What the left rail is showing. */
  railMode: RailMode
  kind: OutputKind
  modelId: string
  values: Values
  /** Attached reference files, keyed by the field they belong to. */
  refs: Record<string, AssetRef[]>
  variations: number
  submitting: boolean
  errors: string[]

  // ---- library
  generations: Generation[]
  batches: Batch[]
  presets: Preset[]
  currentBatchId?: string
  selectedId?: string
  filter: 'batch' | 'all'
  /**
   * Set by `animate` so the next batch records what it descended from.
   * Cleared once consumed.
   */
  pendingParentId?: string

  // ---- ui
  theme: Theme
  showSettings: boolean
}

interface Actions {
  boot: () => Promise<void>
  setTheme: (t: Theme) => void
  toggleSettings: (v?: boolean) => void

  setKind: (k: OutputKind) => void
  setRailMode: (m: RailMode) => void
  setModel: (id: string) => void
  setValue: (key: string, value: Values[string]) => void
  setVariations: (n: number) => void

  addFiles: (fieldKey: string, files: File[]) => Promise<void>
  removeRef: (fieldKey: string, refId: string) => void

  generate: () => Promise<void>
  /**
   * Submit a batch that did not come from the composer rail. Throws rather
   * than writing to `errors`, so a caller with its own UI can present it.
   */
  submitBatch: (spec: SubmitSpec) => Promise<{ batchId: string; generationIds: string[] }>
  cancel: (genId: string) => Promise<void>
  remove: (genId: string) => Promise<void>
  retry: (genId: string) => Promise<void>
  retryBatch: (batchId: string) => Promise<void>

  select: (id?: string) => void
  setFilter: (f: 'batch' | 'all') => void

  fork: (gen: Generation) => void
  animate: (gen: Generation) => Promise<void>

  savePreset: (name: string, shared: boolean) => Promise<void>
  applyPreset: (p: Preset) => void
  deletePreset: (id: string) => Promise<void>

  refreshCredits: () => Promise<void>
}

export const useStore = create<State & Actions>((set, get) => ({
  ready: false,
  railMode: 'image',
  kind: 'image',
  modelId: DEFAULT_MODEL.image,
  values: defaultValues(getModel(DEFAULT_MODEL.image)!),
  refs: {},
  variations: 1,
  submitting: false,
  errors: [],
  generations: [],
  batches: [],
  presets: [],
  filter: 'batch',
  theme: (localStorage.getItem(LS.theme) as Theme) ?? 'dark',
  showSettings: false,

  // ------------------------------------------------------------------ boot

  async boot() {
    // StrictMode double-invokes effects in dev; boot once.
    if (booting) return
    booting = true

    const theme = get().theme
    document.documentElement.dataset.theme = theme

    const storage: StorageAdapter = new ServerAdapter()
    try {
      await withTimeout(storage.init(), BOOT_TIMEOUT_MS, 'The GenCenter server did not respond')
    } catch (err) {
      set({ ready: true, bootError: err instanceof Error ? err.message : String(err) })
      return
    }

    const engine = new JobEngine({
      storage,
      onUpdate: (gen) => {
        set((s) => ({
          generations: s.generations.map((g) => (g.id === gen.id ? { ...g, ...gen } : g)),
        }))
      },
    })

    /*
      Loading the library must never be able to hang the app.

      A stalled request answers neither success nor error, and an unbounded
      await here would leave the app behind its "starting…" spinner forever.
      An empty library you can still generate into beats a spinner
      that never resolves, so a failure here is reported and boots anyway.
    */
    let generations: Generation[] = []
    let batches: Batch[] = []
    let presets: Preset[] = []
    let loadError: string | undefined

    try {
      ;[generations, batches, presets] = await withTimeout(
        Promise.all([
          // Only the newest page at boot. The full 500 with prompts is ~4 MB
          // (long Seedance prompts, stored in both prompt and params), which a
          // slow link takes ~20s to download — past the timeout, so the whole
          // library showed empty. The rest is backfilled after boot.
          storage.listGenerations(BOOT_PAGE),
          storage.listBatches(),
          storage.listPresets().catch(() => []),
        ]),
        BOOT_TIMEOUT_MS,
        `The library did not respond within ${BOOT_TIMEOUT_MS / 1000}s`,
      )
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err)
    }

    // Object URLs die on reload — re-derive a usable URL for anything stored.
    // Bounded for the same reason; a generation keeps its stored URL if the
    // re-derivation stalls.
    const hydrated = await withTimeout(
      Promise.all(
        generations.map(async (g) =>
          g.state === 'success' ? { ...g, mediaUrl: await storage.resolveMediaUrl(g) } : g,
        ),
      ),
      BOOT_TIMEOUT_MS,
      'timed out',
    ).catch(() => generations)

    set({
      ready: true,
      storage,
      engine,
      generations: hydrated,
      batches,
      presets,
      currentBatchId: batches[0]?.id,
      bootError: loadError,
    })

    // Resume anything that was still rendering when the tab closed. Bounded,
    // and non-fatal — the app is already usable by this point.
    try {
      const pending = await withTimeout(
        storage.pendingGenerations(),
        BOOT_TIMEOUT_MS,
        'timed out',
      )
      for (const gen of pending) engine.track(gen)
    } catch {
      /* nothing to resume is not worth blocking on */
    }

    // Backfill the older library in the background. No timeout: it is not
    // blocking anything, and a slow link should still get there. Rows already
    // in state (including anything generated meanwhile) win over the backfill.
    if (!loadError && generations.length === BOOT_PAGE) {
      void (async () => {
        try {
          const older = await storage.listGenerations(LIBRARY_LIMIT - BOOT_PAGE, BOOT_PAGE)
          const withUrls = await Promise.all(
            older.map(async (g) =>
              g.state === 'success'
                ? { ...g, mediaUrl: await storage.resolveMediaUrl(g).catch(() => g.mediaUrl) }
                : g,
            ),
          )
          set((s) => {
            const have = new Set(s.generations.map((g) => g.id))
            return { generations: [...s.generations, ...withUrls.filter((g) => !have.has(g.id))] }
          })
        } catch (err) {
          console.warn('[library] backfill of older generations failed', err)
        }
      })()
    }

    void get().refreshCredits()
  },

  setTheme(t) {
    localStorage.setItem(LS.theme, t)
    document.documentElement.dataset.theme = t
    set({ theme: t })
  },

  toggleSettings(v) {
    set((s) => ({ showSettings: v ?? !s.showSettings }))
  },

  // -------------------------------------------------------------- composer

  setRailMode(mode) {
    if (mode === get().railMode) return
    set({ railMode: mode })
    // The Ad Cloner has its own screens, so the composer is left exactly as the
    // user had it and is restored untouched on the way back.
    if (mode === 'image' || mode === 'video') get().setKind(mode)
  },

  setKind(kind) {
    if (kind === get().kind) return
    const available = modelsFor(kind)
    const preferred = available.find((m) => m.id === DEFAULT_MODEL[kind]) ?? available[0]
    set({
      kind,
      modelId: preferred.id,
      values: carryOver(get().values, defaultValues(preferred)),
      refs: {},
      variations: 1,
      errors: [],
    })
  },

  setModel(id) {
    const model = getModel(id)
    if (!model) return
    // Keep the prompt when switching models — it's the expensive part to retype.
    set((s) => ({
      modelId: id,
      values: carryOver(s.values, defaultValues(model)),
      refs: pruneRefs(s.refs, model.fields.map((f) => f.key)),
      variations: Math.min(s.variations, model.maxVariations),
      errors: [],
    }))
  },

  setValue(key, value) {
    set((s) => ({ values: { ...s.values, [key]: value }, errors: [] }))
  },

  setVariations(n) {
    const model = getModel(get().modelId)
    set({ variations: Math.max(1, Math.min(n, model?.maxVariations ?? 4)) })
  },

  async addFiles(fieldKey, files) {
    const { storage } = get()
    if (!storage) return
    const model = getModel(get().modelId)
    const field = model?.fields.find((f) => f.key === fieldKey)
    const max = field && field.type === 'files' ? field.max : 1

    const existing = get().refs[fieldKey] ?? []
    const room = Math.max(0, max - existing.length)
    const accepted = files.slice(0, room)
    if (accepted.length === 0) return

    // Show placeholders immediately so the UI never feels stalled on upload.
    const placeholders: AssetRef[] = accepted.map((f) => ({
      id: crypto.randomUUID(),
      url: '',
      previewUrl: URL.createObjectURL(f),
      name: f.name,
      mimeType: f.type,
      size: f.size,
      uploading: true,
    }))
    set((s) => ({ refs: { ...s.refs, [fieldKey]: [...(s.refs[fieldKey] ?? []), ...placeholders] } }))

    await Promise.all(
      accepted.map(async (file, i) => {
        const id = placeholders[i].id
        try {
          // Read media length locally, before upload — it drives the duration
          // match below and is worth showing either way.
          const durationSeconds = await mediaDuration(file).catch(() => undefined)
          const { kieUrl } = await storage.uploadReference(file)
          patchRef(set, fieldKey, id, { url: kieUrl, uploading: false, durationSeconds })
        } catch (err) {
          patchRef(set, fieldKey, id, {
            uploading: false,
            error: err instanceof Error ? err.message : 'Upload failed',
          })
        }
      }),
    )
    syncRefValues(set, get, fieldKey)
    matchDurationToAudio(set, get)
  },

  removeRef(fieldKey, refId) {
    set((s) => ({
      refs: { ...s.refs, [fieldKey]: (s.refs[fieldKey] ?? []).filter((r) => r.id !== refId) },
    }))
    syncRefValues(set, get, fieldKey)
  },

  // ------------------------------------------------------------- generate

  async generate() {
    const { storage, engine, modelId, values, variations, kind } = get()
    if (!storage || !engine) return

    const model = getModel(modelId)
    if (!model) return

    if (model.unavailable) {
      set({ errors: [model.unavailable] })
      return
    }

    // Block on references that aren't ready. Submitting now would drop them
    // from the payload and the model would run without them — which reads as
    // a model failure rather than an upload problem, so it must be caught here.
    const allRefs = Object.values(get().refs).flat()
    if (allRefs.some((r) => r.uploading)) {
      set({ errors: ['References are still uploading'] })
      return
    }
    const broken = allRefs.filter((r) => r.error || !r.url)
    if (broken.length) {
      set({
        errors: broken.map(
          (r) => `${r.name}: ${r.error ?? 'did not upload — remove it and try again'}`,
        ),
      })
      return
    }

    const errors = validate(model, values)
    if (errors.length) {
      set({ errors })
      return
    }

    set({ submitting: true, errors: [] })

    try {
      await get().submitBatch({
        modelId,
        kind,
        values,
        variations,
        parentId: get().pendingParentId,
      })
      set({ submitting: false, pendingParentId: undefined, errors: [] })
    } catch (err) {
      set({
        submitting: false,
        pendingParentId: undefined,
        errors: [err instanceof Error ? err.message : 'Could not submit'],
      })
    }
  },

  /*
    The bookkeeping every submission needs, independent of where the payload
    came from. `generate` reads the composer; anything else can call this
    directly. Both land here so batches, lineage, polling, persistence and the
    credit refresh only exist once.
  */
  async submitBatch(spec) {
    const { storage, engine } = get()
    if (!storage || !engine) throw new Error('Storage is not ready')

    const model = getModel(spec.modelId)
    if (!model) throw new Error(`Unknown model: ${spec.modelId}`)
    if (model.unavailable) throw new Error(model.unavailable)

    const variations = spec.variations ?? 1
    const prompt = String(spec.values.prompt ?? '')

    const batch: Batch = {
      id: crypto.randomUUID(),
      userId: storage.currentUserId(),
      title: spec.title ?? titleFrom(prompt),
      kind: spec.kind,
      modelId: spec.modelId,
      prompt,
      params: spec.values,
      createdAt: Date.now(),
    }
    await storage.saveBatch(batch)
    set((s) => ({ batches: [batch, ...s.batches], currentBatchId: batch.id, filter: 'batch' }))

    const generationIds: string[] = []

    // Most kie.ai models return one asset per task, so N variations means N
    // tasks. Fire them together rather than in sequence.
    const results = await Promise.allSettled(
      Array.from({ length: variations }, async (_, i) => {
        const gen: Generation = {
          id: crypto.randomUUID(),
          batchId: batch.id,
          userId: storage.currentUserId(),
          taskId: null,
          modelId: spec.modelId,
          api: model.api,
          kind: spec.kind,
          state: 'queuing',
          progress: 0,
          prompt,
          params: spec.values,
          variationIndex: i,
          parentId: spec.parentId,
          createdAt: Date.now(),
        }
        generationIds[i] = gen.id
        set((s) => ({ generations: [gen, ...s.generations] }))

        try {
          const taskId = await createTask(model, spec.values)
          const submitted = { ...gen, taskId }
          await storage.saveGeneration(submitted)
          set((s) => ({
            generations: s.generations.map((g) => (g.id === gen.id ? submitted : g)),
          }))
          engine.track(submitted)
        } catch (err) {
          const msg = err instanceof KieError ? err.message : 'Could not submit to kie.ai'
          const failed: Generation = {
            ...gen,
            state: 'fail',
            failMsg: msg,
            completedAt: Date.now(),
          }
          await storage.saveGeneration(failed).catch(() => {})
          set((s) => ({ generations: s.generations.map((g) => (g.id === gen.id ? failed : g)) }))
          throw err
        }
      }),
    )

    void get().refreshCredits()

    if (results.every((r) => r.status === 'rejected')) {
      throw new Error(firstReason(results) ?? 'Every variation failed to submit')
    }
    return { batchId: batch.id, generationIds }
  },

  async cancel(genId) {
    await get().engine?.cancel(genId)
  },

  async remove(genId) {
    const { storage } = get()
    await storage?.deleteGeneration(genId)
    set((s) => ({
      generations: s.generations.filter((g) => g.id !== genId),
      selectedId: s.selectedId === genId ? undefined : s.selectedId,
    }))
  },

  /**
   * Resubmits a failed generation in place — same row, same tile.
   *
   * Everything needed to run it again is already on the row, so this never
   * asks the user to re-enter anything. Reviving the existing row rather than
   * inserting a new one keeps the shared library free of dead tiles; the cost
   * is that the previous failure message is overwritten.
   *
   * Handles both failure modes. A submit-time failure never got a taskId
   * because createTask itself threw; a render-time failure has one that kie.ai
   * has already resolved as failed. The stale taskId is cleared either way.
   */
  async retry(genId) {
    const { storage, engine, generations } = get()
    if (!storage || !engine) return

    const gen = generations.find((g) => g.id === genId)
    if (!gen) return
    if (gen.state !== 'fail' && gen.state !== 'cancelled') return

    // A double-click would otherwise submit twice and bill twice.
    if (engine.isTracking(genId)) return

    const model = getModel(gen.modelId)
    if (!model) {
      set({ errors: [`${gen.modelId} is no longer available, so this can't be retried`] })
      return
    }
    if (model.unavailable) {
      set({ errors: [model.unavailable] })
      return
    }

    const queued: Generation = {
      ...gen,
      state: 'queuing',
      progress: 0,
      taskId: null,
      failMsg: undefined,
      completedAt: undefined,
    }
    await storage.saveGeneration(queued).catch(() => {})
    set((s) => ({
      errors: [],
      generations: s.generations.map((g) => (g.id === genId ? queued : g)),
    }))

    try {
      const taskId = await createTask(model, gen.params)
      const submitted = { ...queued, taskId }
      await storage.saveGeneration(submitted)
      set((s) => ({ generations: s.generations.map((g) => (g.id === genId ? submitted : g)) }))
      engine.track(submitted)
    } catch (err) {
      // Put it back to failed. Leaving the tile on "queued" would be worse than
      // the original failure — nothing is polling it, so it would sit there.
      const msg = err instanceof KieError ? err.message : 'Could not submit to kie.ai'
      const failed: Generation = { ...queued, state: 'fail', failMsg: msg, completedAt: Date.now() }
      await storage.saveGeneration(failed).catch(() => {})
      set((s) => ({ generations: s.generations.map((g) => (g.id === genId ? failed : g)) }))
      throw err
    } finally {
      void get().refreshCredits()
    }
  },

  /**
   * Retries every failed generation in a batch.
   *
   * Whole batches fail together more often than single variations do — an
   * expired session or an empty credit balance rejects every task in the batch
   * identically — so recovering one tile at a time is the wrong unit of work.
   * Fired concurrently, like `generate` does with variations.
   */
  async retryBatch(batchId) {
    const failed = get().generations.filter((g) => g.batchId === batchId && g.state === 'fail')
    if (!failed.length) return
    // allSettled, not all: one retry failing again must not stop the others.
    await Promise.allSettled(failed.map((g) => get().retry(g.id)))
  },

  // ---------------------------------------------------------------- library

  select(id) {
    set({ selectedId: id })
  },

  setFilter(filter) {
    set({ filter })
  },

  fork(gen) {
    const model = getModel(gen.modelId)
    if (!model) return
    // Reference URLs are already kie-hosted, so they can be reused as-is.
    const refs: Record<string, AssetRef[]> = {}
    for (const f of model.fields) {
      if (f.type !== 'files') continue
      const urls = gen.params[f.key]
      if (Array.isArray(urls)) {
        refs[f.key] = urls.map((url) => ({
          id: crypto.randomUUID(),
          url,
          previewUrl: url,
          name: 'reference',
          mimeType: f.accept === 'image' ? 'image/*' : `${f.accept}/*`,
          size: 0,
        }))
      }
    }
    set({
      kind: gen.kind,
      modelId: gen.modelId,
      values: { ...gen.params },
      refs,
      selectedId: undefined,
      errors: [],
    })
  },

  async animate(gen) {
    const { storage } = get()
    if (!storage || gen.kind !== 'image') return

    // Prefer the standard video default — a one-click action shouldn't
    // silently land on the most expensive model in the catalogue.
    const candidates = modelsFor('video').filter((m) => !m.unavailable && animateTargetField(m))
    const target =
      candidates.find((m) => m.id === DEFAULT_MODEL.video) ?? candidates[0]
    if (!target) return
    const fieldKey = animateTargetField(target)!

    set({
      kind: 'video',
      modelId: target.id,
      values: {
        ...defaultValues(target),
        // Switch a multi-mode model into its image mode, or the frame we're
        // about to attach would be hidden and dropped from the payload.
        ...(target.animateDefaults ?? {}),
        prompt: gen.prompt,
      },
      refs: {
        [fieldKey]: [
          {
            id: crypto.randomUUID(),
            url: '',
            previewUrl: gen.mediaUrl,
            name: 'source frame',
            mimeType: gen.mimeType ?? 'image/*',
            size: 0,
            uploading: true,
          },
        ],
      },
      selectedId: undefined,
      errors: [],
      // Lineage: whatever this produces descends from the still.
      pendingParentId: gen.id,
    })

    const refId = get().refs[fieldKey][0].id
    try {
      // kie.ai can't read a blob: URL, so re-register the actual bytes.
      const src = gen.mediaUrl ?? gen.sourceUrl
      if (!src) throw new Error('This generation has no media to animate')
      const blob = await (await fetch(src)).blob()
      const file = new File([blob], `${gen.id}.${blob.type.includes('png') ? 'png' : 'jpg'}`, {
        type: blob.type || 'image/jpeg',
      })
      const { kieUrl } = await storage.uploadReference(file)
      patchRef(set, fieldKey, refId, { url: kieUrl, uploading: false })
    } catch (err) {
      patchRef(set, fieldKey, refId, {
        uploading: false,
        error: err instanceof Error ? err.message : 'Could not attach the source frame',
      })
    }
    syncRefValues(set, get, fieldKey)
  },

  // --------------------------------------------------------------- presets

  async savePreset(name, shared) {
    const { storage, kind, modelId, values } = get()
    if (!storage) return
    const preset: Preset = {
      id: crypto.randomUUID(),
      userId: storage.currentUserId(),
      name,
      kind,
      modelId,
      // Drop the prompt — a preset is a look, not a specific shot.
      params: Object.fromEntries(Object.entries(values).filter(([k]) => k !== 'prompt')),
      shared,
      createdAt: Date.now(),
    }
    await storage.savePreset(preset)
    set((s) => ({ presets: [preset, ...s.presets] }))
  },

  applyPreset(p) {
    const model = getModel(p.modelId)
    if (!model) return
    set((s) => ({
      kind: p.kind,
      modelId: p.modelId,
      // Preserve whatever prompt is already typed.
      values: { ...defaultValues(model), ...p.params, prompt: s.values.prompt },
      errors: [],
    }))
  },

  async deletePreset(id) {
    await get().storage?.deletePreset(id)
    set((s) => ({ presets: s.presets.filter((p) => p.id !== id) }))
  },

  // --------------------------------------------------------------- account

  async refreshCredits() {
    try {
      set({ credits: await getCredits() })
    } catch {
      set({ credits: undefined })
    }
  },
}))

// ------------------------------------------------------------------ helpers

type SetFn = (fn: (s: State & Actions) => Partial<State>) => void

/*
  Dev-only handle so the store can be driven from the console or a browser
  test without wiring a test harness through the UI. Guarded by import.meta.env
  .DEV, so it is dead code in a production build.
*/
if (import.meta.env.DEV) {
  ;(window as unknown as Record<string, unknown>).__gcStore = useStore
}

/**
 * Rejects if `p` has not settled within `ms`.
 *
 * Every network call in boot() goes through this. An unreachable server can
 * stall rather than fail, and an await with no bound turns that into a
 * permanent spinner with no diagnostic. The timer never rejects the
 * work itself, only our willingness to keep waiting for it.
 */
function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    p.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

function patchRef(set: SetFn, fieldKey: string, refId: string, patch: Partial<AssetRef>) {
  set((s) => ({
    refs: {
      ...s.refs,
      [fieldKey]: (s.refs[fieldKey] ?? []).map((r) => (r.id === refId ? { ...r, ...patch } : r)),
    },
  }))
}

/** Reads the length of an audio or video file without uploading it. */
function mediaDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    if (!/^(audio|video)\//.test(file.type)) return reject(new Error('not timed media'))
    const el = document.createElement(file.type.startsWith('audio') ? 'audio' : 'video')
    const url = URL.createObjectURL(file)
    const done = (fn: () => void) => {
      URL.revokeObjectURL(url)
      fn()
    }
    el.preload = 'metadata'
    el.onloadedmetadata = () =>
      done(() =>
        Number.isFinite(el.duration) ? resolve(el.duration) : reject(new Error('no duration')),
      )
    el.onerror = () => done(() => reject(new Error('could not read media')))
    el.src = url
  })
}

/**
 * Snaps the model's duration down to the length of the attached audio.
 *
 * Measured on Minimax H3: asking for 5s against 4.08s of voiceover pads ~1s of
 * silence onto the FRONT of the clip (envelope correlation 0.953 at 0.95s lag).
 * Flooring to 4s lands it at 0.993 correlation with zero lag. Rounding up
 * costs you a lead-in you then have to trim, so floor rather than round.
 */
function matchDurationToAudio(set: SetFn, get: () => State & Actions) {
  const model = getModel(get().modelId)
  const field = model?.fields.find((f) => f.key === 'duration')
  if (!model || !field || field.type !== 'number') return

  const audio = Object.entries(get().refs)
    .filter(([key]) => model.fields.some((f) => f.key === key && f.type === 'files' && f.accept === 'audio'))
    .flatMap(([, list]) => list)
    .map((r) => r.durationSeconds)
    .filter((d): d is number => typeof d === 'number' && d > 0)

  if (!audio.length) return

  const longest = Math.max(...audio)
  const matched = Math.max(field.min, Math.min(field.max, Math.floor(longest)))
  if (get().values.duration === matched) return

  set((s) => ({ values: { ...s.values, duration: matched } }))
}

/**
 * Mirrors uploaded reference URLs into `values` so buildInput sees them.
 *
 * Also mirrors the total length of timed media as `<key>_seconds`: Wan 3.0 and
 * Kling 4.0 bill the input video's length on top of the output, so the
 * estimate needs it. buildInput never sends it — every model picks its keys.
 */
function syncRefValues(set: SetFn, get: () => State & Actions, fieldKey: string) {
  const ready = (get().refs[fieldKey] ?? []).filter((r) => r.url && !r.error)
  const urls = ready.map((r) => r.url)
  const timed = ready.map((r) => r.durationSeconds).filter((d): d is number => typeof d === 'number')
  // Only when every clip was measured — a partial sum would under-quote.
  const seconds = timed.length && timed.length === ready.length ? timed.reduce((a, b) => a + b, 0) : undefined
  set((s) => ({
    values: { ...s.values, [fieldKey]: urls, [`${fieldKey}_seconds`]: seconds },
  }))
}

/** Keeps shared keys (notably the prompt) when swapping models. */
function carryOver(previous: Values, next: Values): Values {
  const merged = { ...next }
  if (typeof previous.prompt === 'string' && previous.prompt.trim()) merged.prompt = previous.prompt
  return merged
}

function pruneRefs(refs: Record<string, AssetRef[]>, allowed: string[]) {
  return Object.fromEntries(Object.entries(refs).filter(([k]) => allowed.includes(k)))
}

function titleFrom(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim()
  if (!clean) return 'Untitled batch'
  return clean.length > 48 ? `${clean.slice(0, 48)}…` : clean
}

function firstReason(results: PromiseSettledResult<unknown>[]): string | undefined {
  for (const r of results) {
    if (r.status === 'rejected') {
      return r.reason instanceof Error ? r.reason.message : String(r.reason)
    }
  }
  return undefined
}
