/**
 * An Ad Cloner project, as the cloner engine writes it (cloner/references/project-json.md)
 * and the local server serves it at /cloner-data/<project>/project.json.
 * Read-only here: the engine is the only writer.
 */

export const CLONER_BASE = '/cloner-data'

export type StepStatus = 'done' | 'review' | 'todo' | 'running' | 'ready'
export type StepKey = 'reference' | 'script' | 'elements' | 'voiceover' | 'storyboard' | 'cut' | 'media'

export type Step = { key: StepKey; label: string; status: StepStatus; note: string }

export type ShotPlan = {
  shot: string
  characters: string[]
  location: string
  props: string[]
  product: boolean
  hands: string
  change: 'keep' | 'recast' | 'replace' | string
  note: string
}

export type ShotFit = { beat: string; shot: string; verdict: string; why: string; replacement: string }

export type Shot = {
  id: string
  start: number
  end: number
  beat: string | null
  description: string
  shot_type: string
  same_take: boolean
  missed_cut: boolean
  transition: string
  first: string
  last: string
  plan?: ShotPlan | null
  fit?: ShotFit | null
  frame?: Frame | null
  frame_history?: Frame[]
  clip?: Clip | null
  clip_history?: Clip[]
  pinned?: boolean
  director_notes?: string[]
}

export type Frame = {
  image: string
  full: string
  version: number
  prompt: string
  motion: string
  credits?: number | null
  made: string
}

export type Clip = { video: string; poster: string; version: number; seconds: number; credits?: number | null; frame_version: number; made: string }

export type VoFinal = {
  voice: string
  speed: string
  files: Record<string, string>
  durations: Record<string, number>
  duration: number
  beats: { id: string; start: number; end: number }[]
}

export type CaptionWord = { w: string; s: number; e: number }
export type CaptionChunk = { s: number; e: number; words: CaptionWord[] }
export type CaptionCfg = {
  on: boolean
  style: 'bold' | 'typewriter' | 'karaoke' | 'one_word' | 'plain'
  font: 'Montserrat' | 'Rubik' | 'Rubik Italic' | 'Poppins'
  size: number
  height: number
  highlight: string
  words_per: number
}
export type Segment = {
  shot: string
  start: number
  end: number
  w0: number | null
  w1: number | null
  source: 'clip' | 'frame' | 'reference'
  short_by: number
  hook?: boolean
}
export type Render = {
  hook: string
  segments: Segment[]
  duration: number
  music_switch: number | null
  clean: string
  captioned: string
  poster: string
  captions: CaptionChunk[]
  made: string
}
export type Timeline = {
  body: { shot: string; w0: number | null; skip: boolean; why: string }[]
  music_switch_word?: number
  retime_notes?: string
  captions?: CaptionCfg
  music?: { on: boolean; volume: number; tension?: string; sales?: string }
}
export type ReviewItem = {
  shot: string
  ok: boolean
  issues: { type: string; detail: string }[]
  fix?: { kind: 'clip' | 'frame' | 'none'; note?: string }
}
export type EditLog = { at: string; instruction: string; summary: string; actions: unknown[] }

export type Cut = { hook: string; clean: string; captioned: string; poster: string; duration: number; made: string }

export type Beat = {
  id: string
  role: string
  start: number
  end: number
  shots: string[]
  ref_vo: string
  words: number
  job: string
  visual_pattern: string
  new_vo: string
  new_words: number
}

export type Hook = { id: string; text: string; words: number }
export type Flag = { where: string; quote: string; issue: string; detail: string }

export type CastRole = { char: string; ref_shots: string[]; ref_description: string; wardrobe: string; why: string }
export type CastMember = { code: string; name: string; image?: string; locked: boolean; new?: boolean; look?: string; roles: CastRole[] }

export type Location = { id: string; name: string; description: string; ref_shots: string[]; image?: string }
export type Prop = { id: string; name: string; description: string; ref_shots: string[]; image?: string | null }

export type VoTake = { part: string; file: string; duration: number }
export type VoOption = { voice: string; speed: string; items: VoTake[] }

export type Decision = { id: string; q: string; detail: string }

export type ClonerProject = {
  id: string
  title: string
  created: string
  product: { code?: string; folder: string; name: string; brand?: string; has_sayable?: boolean; images?: string[]; facts?: string }
  reference: { video: string; duration: number; source: string; brand: string; shots: number; wpm: number }
  steps: Step[]
  beats: Beat[]
  hooks: Hook[]
  brief: string
  flags: Flag[]
  shots: Shot[]
  cast: CastMember[]
  locations: Location[]
  props: Prop[]
  product_shots: { shot: string; what_changes: string }[]
  vo: VoOption[]
  decisions: Decision[]
  vo_final?: VoFinal | null
  timeline?: Timeline
  renders?: Record<string, Render>
  review?: { made: string; items: ReviewItem[] }
  edits?: EditLog[]
  intake?: {
    stages: Record<string, { state: 'running' | 'done' | 'error'; note: string; at: string }>
    current: string | null
    done: boolean
    error?: string | null
    payload?: Record<string, unknown>
  }
  package?: { zip: string; size: number; made: string; clips: number; hooks: string[]; srt?: Record<string, string>; cuts_made?: string } | null
  cuts?: Cut[]
  cut_sources?: { clip: number; frame: number; reference: number }
}

export type Product = { code: string; name: string; brand: string; sayable: boolean; has_pack: boolean; thumb: string }

export type ClonerIndex = {
  projects: { id: string; title: string; created: string; product: string; thumb: string; status: string }[]
}

export const media = (projectId: string, path: string) => `${CLONER_BASE}/${projectId}/${path}`

export const fmtTime = (s: number) => {
  const m = Math.floor(s / 60)
  const r = s - m * 60
  return `${m}:${r.toFixed(1).padStart(4, '0')}`
}
