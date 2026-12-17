import type { Generation } from './types'
import { getTask, KieError } from './kie'
import type { StorageAdapter } from './storage/types'

/**
 * The polling engine.
 *
 * kie.ai is async-only and its webhooks can't reach a Mac on a home network,
 * so we poll. Every in-flight job gets its own loop; they run concurrently, so
 * a batch of 4 variations resolves in the time of the slowest one rather than
 * the sum. Pollers are keyed by generation ID and are idempotent — calling
 * `track` twice for the same job is a no-op, which is what makes resume-on-
 * reload safe.
 */

/** Backoff schedule in ms. Video takes minutes; images often seconds. */
function delayFor(attempt: number): number {
  if (attempt < 3) return 3_000
  if (attempt < 8) return 5_000
  if (attempt < 20) return 10_000
  return 15_000
}

/** Give up after ~25 minutes of no terminal state. */
const MAX_ELAPSED_MS = 25 * 60 * 1000

export interface JobEngineDeps {
  storage: StorageAdapter
  onUpdate: (gen: Generation) => void
}

export class JobEngine {
  private active = new Map<string, AbortController>()
  private deps: JobEngineDeps

  constructor(deps: JobEngineDeps) {
    this.deps = deps
  }

  isTracking(genId: string) {
    return this.active.has(genId)
  }

  get activeCount() {
    return this.active.size
  }

  /** Starts polling a submitted generation. Safe to call more than once. */
  track(gen: Generation) {
    if (!gen.taskId) return
    if (this.active.has(gen.id)) return

    const ctl = new AbortController()
    this.active.set(gen.id, ctl)
    void this.loop(gen, ctl.signal).finally(() => this.active.delete(gen.id))
  }

  /** Stops polling and marks the job cancelled locally. */
  async cancel(genId: string) {
    this.active.get(genId)?.abort()
    this.active.delete(genId)
    await this.deps.storage.updateGeneration(genId, {
      state: 'cancelled',
      completedAt: Date.now(),
    })
    const updated = await this.deps.storage.getGeneration(genId)
    if (updated) this.deps.onUpdate(updated)
  }

  stopAll() {
    for (const ctl of this.active.values()) ctl.abort()
    this.active.clear()
  }

  private async loop(gen: Generation, signal: AbortSignal) {
    const started = Date.now()
    let attempt = 0
    let consecutiveErrors = 0

    while (!signal.aborted) {
      await sleep(delayFor(attempt), signal)
      if (signal.aborted) return
      attempt++

      if (Date.now() - started > MAX_ELAPSED_MS) {
        await this.fail(gen, 'Timed out after 25 minutes with no result from kie.ai')
        return
      }

      let status
      try {
        status = await getTask(gen.taskId!, gen.api === 'veo' ? 'veo' : 'jobs')
        consecutiveErrors = 0
      } catch (err) {
        consecutiveErrors++
        // A transient network blip shouldn't kill a job that may still be
        // rendering; three in a row means something is genuinely wrong.
        if (consecutiveErrors >= 3) {
          const msg = err instanceof KieError ? err.message : 'Lost contact with kie.ai'
          await this.fail(gen, msg)
          return
        }
        continue
      }

      if (status.state === 'success') {
        await this.succeed(gen, status.resultUrls, status.creditsConsumed)
        return
      }

      if (status.state === 'fail') {
        await this.fail(gen, status.failMsg ?? 'Generation failed', status.creditsConsumed)
        return
      }

      // Still working — surface progress.
      const progress = clampProgress(status.progress, attempt)
      const state = status.state === 'waiting' || status.state === 'queuing' ? 'queuing' : 'generating'
      if (progress !== gen.progress || state !== gen.state) {
        gen = { ...gen, progress, state }
        await this.deps.storage.updateGeneration(gen.id, { progress, state })
        this.deps.onUpdate(gen)
      }
    }
  }

  private async succeed(gen: Generation, urls: string[], credits?: number) {
    const sourceUrl = urls[0]

    // Copy out of kie.ai before its URL expires. A failed copy is not fatal —
    // we keep the expiring URL and the UI flags it.
    const { mediaUrl, mimeType, persisted } = await this.deps.storage.persistMedia(
      gen.id,
      sourceUrl,
    )

    const patch: Partial<Generation> = {
      state: 'success',
      progress: 100,
      sourceUrl,
      mimeType,
      creditsConsumed: credits,
      completedAt: Date.now(),
      failMsg: persisted ? undefined : 'Stored as a temporary kie.ai link — download to keep it',
    }
    await this.deps.storage.updateGeneration(gen.id, patch)
    this.deps.onUpdate({ ...gen, ...patch, mediaUrl })
  }

  private async fail(gen: Generation, msg: string, credits?: number) {
    const patch: Partial<Generation> = {
      state: 'fail',
      failMsg: msg,
      creditsConsumed: credits,
      completedAt: Date.now(),
    }
    await this.deps.storage.updateGeneration(gen.id, patch)
    this.deps.onUpdate({ ...gen, ...patch })
  }
}

/**
 * kie.ai's progress field is unreliable across models — some never report it.
 * Fall back to a curve that creeps toward 90% so the bar always moves.
 */
function clampProgress(reported: number | undefined, attempt: number): number {
  if (typeof reported === 'number' && reported > 0) {
    return Math.min(99, reported <= 1 ? Math.round(reported * 100) : Math.round(reported))
  }
  return Math.min(90, Math.round(100 * (1 - Math.exp(-attempt / 9))))
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t)
        resolve()
      },
      { once: true },
    )
  })
}
