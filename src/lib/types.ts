// Core domain types for GenCenter.

export type OutputKind = 'image' | 'video'

export type FieldValue = string | number | boolean | string[] | undefined

export type Values = Record<string, FieldValue>

/**
 * Shared by every control.
 *
 * `visibleWhen` lets one model expose different controls depending on its own
 * settings — Minimax H3 changes which references it accepts based on the mode
 * you pick. A hidden field is not rendered, not validated, and not sent.
 */
interface FieldBase {
  key: string
  label: string
  hint?: string
  required?: boolean
  visibleWhen?: (v: Values) => boolean
}

/** A single control in the left rail. The rail renders itself from these. */
export type FieldDef = FieldBase &
  (
    | {
        type: 'textarea'
        placeholder?: string
        maxLength?: number
        rows?: number
      }
    | {
        type: 'enum'
        values: string[]
        default?: string
        /** `chips` renders a wrapping row of buttons, `select` a dropdown. */
        layout?: 'chips' | 'select'
        /** Hide/disable specific values when another field has a given value. */
        constrain?: (v: Values, value: string) => string | null
      }
    | {
        type: 'number'
        min: number
        max: number
        step?: number
        default?: number
        unit?: string
      }
    | {
        type: 'bool'
        default?: boolean
      }
    | {
        type: 'files'
        accept: 'image' | 'video' | 'audio'
        max: number
      }
  )

/** Everything the app needs to know about one kie.ai model. */
export interface ModelDef {
  /** Registry key — also the value stored on a generation. */
  id: string
  label: string
  vendor: string
  kind: OutputKind
  blurb: string
  /**
   * Which kie.ai API this model speaks. `jobs` = the unified
   * /api/v1/jobs/createTask contract. `veo` = the separate
   * /api/v1/veo/generate contract with a flat body.
   */
  api: 'jobs' | 'veo'
  /**
   * The literal `model` string sent to kie.ai. A function lets one UI entry
   * route to different model IDs — e.g. GPT Image 2 switches to its
   * image-to-image variant the moment a reference is attached.
   */
  taskModel: string | ((v: Values) => string)
  /**
   * Credits per single generation. A function when cost scales with the
   * settings — video models charge by duration and resolution, so a flat
   * number would understate a long 2K render by an order of magnitude.
   * Actuals come back from kie.ai and are recorded per run.
   */
  estCredits: number | ((v: Values) => number)
  maxVariations: number
  fields: FieldDef[]
  /** Maps form values to the kie.ai `input` payload. */
  buildInput: (v: Values) => Record<string, unknown>
  /**
   * Rules that span several fields, run after the per-field checks. For a
   * model whose API rejects the whole request on a cross-field mismatch —
   * Kling 4.0 refuses any prompt `@mention` that names an asset not attached.
   */
  crossCheck?: (v: Values) => string[]
  /** Set when kie.ai has the model disabled; UI greys it out with the reason. */
  unavailable?: string
  /**
   * Values forced when a still is handed over by the Animate action — a model
   * with modes needs to be switched into the image one, or the frame it was
   * just given would be hidden and dropped from the payload.
   */
  animateDefaults?: Values
  /** Short capability summary shown under the model picker. */
  tags: string[]
}

export type JobState =
  | 'uploading'
  | 'queuing'
  | 'generating'
  | 'success'
  | 'fail'
  | 'cancelled'

export const TERMINAL_STATES: JobState[] = ['success', 'fail', 'cancelled']

export interface Generation {
  id: string
  batchId: string
  userId: string | null
  taskId: string | null
  modelId: string
  /** Which kie API produced it — needed to poll the right status endpoint. */
  api: 'jobs' | 'veo'
  kind: OutputKind
  state: JobState
  progress: number
  prompt: string
  /** Full form values, so a generation can be reloaded or forked exactly. */
  params: Values
  /** Index within the batch, for stable ordering of variations. */
  variationIndex: number
  /** kie.ai's temporary URL. Expires — kept only for debugging. */
  sourceUrl?: string
  /** Our permanent copy. This is what the UI renders. */
  mediaUrl?: string
  thumbUrl?: string
  mimeType?: string
  creditsConsumed?: number
  failMsg?: string
  /** Lineage — set when this came from a fork or an image→video handoff. */
  parentId?: string
  createdAt: number
  completedAt?: number
}

export interface Batch {
  id: string
  userId: string | null
  title: string
  kind: OutputKind
  modelId: string
  prompt: string
  params: Values
  createdAt: number
}

export interface Preset {
  id: string
  userId: string | null
  name: string
  kind: OutputKind
  modelId: string
  params: Values
  shared: boolean
  createdAt: number
}

/**
 * A submission that does not come from the composer rail.
 *
 * Lets other features submit generations without reimplementing batch
 * creation, lineage, polling or credit bookkeeping.
 */
export interface SubmitSpec {
  modelId: string
  kind: OutputKind
  values: Values
  variations?: number
  parentId?: string
  title?: string
}

/** A reference file the user attached (image / audio / video). */
export interface AssetRef {
  id: string
  /** URL we hand to kie.ai in the model input. */
  url: string
  /** Local object URL for instant preview before upload finishes. */
  previewUrl?: string
  name: string
  mimeType: string
  size: number
  uploading?: boolean
  error?: string
  /** Length of an audio/video reference, read locally before upload. */
  durationSeconds?: number
}
