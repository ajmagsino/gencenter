import type { ModelDef, OutputKind, Values } from './types'

/**
 * The model registry.
 *
 * Every model ID below was validated against the live kie.ai API with an
 * empty-input probe (a valid model returns a field-validation error; an
 * unknown model returns 422 "model name not supported").
 *
 * To add a model later: append one object here. No UI code changes — the
 * control rail renders itself from `fields`.
 */

// ---------------------------------------------------------------- helpers

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const arr = (v: unknown) => (Array.isArray(v) && v.length ? (v as string[]) : undefined)
const num = (v: unknown) => (typeof v === 'number' && !Number.isNaN(v) ? v : undefined)

/** Drops undefined/empty keys so we never send noise to kie.ai. */
function compact(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''))
}

const PROMPT = (max: number, placeholder: string) =>
  ({
    type: 'textarea' as const,
    key: 'prompt',
    label: 'Prompt',
    required: true,
    maxLength: max,
    rows: 6,
    placeholder,
  })

// ---------------------------------------------------------------- models

export const MODELS: ModelDef[] = [
  // ============================================================== IMAGE

  {
    id: 'gpt-image-2-5-flare',
    label: 'GPT Image 2.5 Flare',
    vendor: 'OpenAI',
    kind: 'image',
    api: 'jobs',
    // One UI entry, two kie.ai models — same split as GPT Image 2.
    taskModel: (v: Values) =>
      arr(v.input_urls)
        ? 'gpt-image-2-5-flare-image-to-image'
        : 'gpt-image-2-5-flare-text-to-image',
    blurb:
      'The 2.5 engine, at GPT Image 2 prices. Lifts the 4K limits and adds a transparent background. No 4:5 — render 3:4 and crop.',
    tags: ['text→image', 'image→image', 'transparent bg', '4K'],
    /*
      Measured live 2026-09-16 on our key: 6 credits @1K, 16 @4K — identical to
      GPT Image 2, so 2.5 is a free upgrade rather than a premium tier.
      2K was not measured; it quotes at the 4K rate so we never under-quote.
    */
    estCredits: (v) => (v.resolution === '1K' ? 6 : 16),
    maxVariations: 4,
    fields: [
      PROMPT(20000, 'Describe the shot, or how to transform the reference…'),
      {
        type: 'files',
        key: 'input_urls',
        label: 'Image references',
        accept: 'image',
        max: 16,
        hint: 'Attach to switch into image→image editing · 30MB each',
      },
      {
        type: 'enum',
        key: 'aspect_ratio',
        label: 'Aspect ratio',
        /*
          Measured: 4:5 and 5:4 are REJECTED outright ("This aspect_ratio is not
          within the range of allowed options") — unlike GPT Image 2, which
          renders them at 1K. 4:5 is the usual feed-ad ratio, so that absence
          is the one real regression in this model. Render 3:4 and centre-crop.
        */
        values: [
          'auto', '1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16',
          '21:9', '27:16', '16:27', '9:8', '8:9',
        ],
        default: 'auto',
        layout: 'chips',
        hint: 'No 4:5 or 5:4 on this model — pick 3:4 and crop',
      },
      {
        type: 'enum',
        key: 'resolution',
        label: 'Resolution',
        values: ['1K', '2K', '4K'],
        default: '1K',
        layout: 'chips',
        /*
          Deliberately unconstrained. GPT Image 2's two rules are both GONE
          here — measured live, `auto` @4K and `1:1` @4K are accepted and
          return a real 2880×2880, they do not silently downgrade. kie.ai's
          docs also claim 9:8 / 8:9 / 27:16 / 16:27 are 1K-only; 9:8 @4K
          measured 3024×2688 and billed the 4K price, so that claim is wrong
          too. Enforcing a rule the API does not have would only block work.
        */
      },
      {
        type: 'enum',
        key: 'background',
        label: 'Background',
        values: ['auto', 'opaque', 'transparent'],
        default: 'auto',
        layout: 'chips',
        /*
          New in 2.5 — GPT Image 2 has no equivalent, and it is the first
          native alpha on kie.ai. Verified 2026-09-16: `transparent` returns
          true 8-bit RGBA with a clean edge, for the same 6 credits.

          One trap if anything downstream trims to the alpha bbox: the subject
          tops out at alpha 253 (never 255) and the background is not a clean
          zero — 22.6% is true 0, the rest carries an alpha 1-9 haze. Invisible
          to the eye, but an unthresholded bbox spans the whole frame and trims
          nothing while reporting success. Threshold above 32 first.
        */
        hint: 'transparent returns a real cutout · threshold alpha>32 before any bbox trim',
      },
    ],
    buildInput: (v) =>
      compact({
        prompt: str(v.prompt),
        input_urls: arr(v.input_urls),
        aspect_ratio: str(v.aspect_ratio),
        resolution: str(v.resolution),
        background: str(v.background),
      }),
  },

  {
    id: 'nano-banana-2',
    label: 'Nano Banana 2',
    vendor: 'Google',
    kind: 'image',
    api: 'jobs',
    taskModel: 'nano-banana-2',
    blurb: 'Gemini 3.1 Flash Image. Fast, Pro-level quality, best-in-class text rendering.',
    tags: ['text→image', 'up to 14 refs', '4K'],
    // Measured: 8 credits @1K, 18 @4K. (Was a flat 6, which under-quoted both.)
    estCredits: (v) => (v.resolution === '1K' ? 8 : 18),
    maxVariations: 6,
    fields: [
      PROMPT(20000, 'Describe the shot…'),
      {
        type: 'files',
        key: 'image_input',
        label: 'Image references',
        accept: 'image',
        max: 14,
        hint: 'Up to 14 · JPEG, PNG, WebP · 30MB each',
      },
      {
        type: 'enum',
        key: 'aspect_ratio',
        label: 'Aspect ratio',
        values: ['auto', '1:1', '4:5', '5:4', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '21:9'],
        default: 'auto',
        layout: 'chips',
      },
      {
        type: 'enum',
        key: 'resolution',
        label: 'Resolution',
        values: ['1K', '2K', '4K'],
        default: '1K',
        layout: 'chips',
        // kie.ai limits `auto` aspect to 1K, and 1:1 cannot go 4K.
        constrain: (v, value) => {
          if (v.aspect_ratio === 'auto' && value !== '1K')
            return '`auto` aspect ratio is limited to 1K'
          if (v.aspect_ratio === '1:1' && value === '4K') return '1:1 cannot generate 4K'
          return null
        },
      },
      {
        type: 'enum',
        key: 'output_format',
        label: 'Format',
        values: ['jpg', 'png'],
        default: 'jpg',
        layout: 'chips',
      },
    ],
    buildInput: (v) =>
      compact({
        prompt: str(v.prompt),
        image_input: arr(v.image_input),
        aspect_ratio: str(v.aspect_ratio),
        resolution: str(v.resolution),
        output_format: str(v.output_format),
      }),
  },

  {
    id: 'gpt-image-2',
    label: 'GPT Image 2',
    vendor: 'OpenAI',
    kind: 'image',
    api: 'jobs',
    // One UI entry, two kie.ai models. Attaching a reference flips it to edit mode.
    taskModel: (v: Values) =>
      arr(v.input_urls) ? 'gpt-image-2-image-to-image' : 'gpt-image-2-text-to-image',
    blurb: 'Photorealism, clean product shots, sharp text. Attach a reference to edit instead.',
    tags: ['text→image', 'image→image', 'up to 16 refs'],
    // Measured: 6 credits @1K, 16 @4K. (Was a flat 12, which doubled the 1K quote.)
    estCredits: (v) => (v.resolution === '1K' ? 6 : 16),
    maxVariations: 4,
    fields: [
      PROMPT(20000, 'Describe the shot, or how to transform the reference…'),
      {
        type: 'files',
        key: 'input_urls',
        label: 'Image references',
        accept: 'image',
        max: 16,
        hint: 'Attach to switch into image→image editing',
      },
      {
        type: 'enum',
        key: 'aspect_ratio',
        label: 'Aspect ratio',
        values: [
          'auto', '1:1', '4:5', '5:4', '2:3', '3:2', '3:4', '4:3',
          '9:16', '16:9', '1:2', '2:1', '9:21', '21:9',
        ],
        default: 'auto',
        layout: 'chips',
      },
      {
        type: 'enum',
        key: 'resolution',
        label: 'Resolution',
        values: ['1K', '2K', '4K'],
        default: '1K',
        layout: 'chips',
        constrain: (v, value) => {
          if (v.aspect_ratio === 'auto' && value !== '1K')
            return '`auto` aspect ratio is limited to 1K'
          if (v.aspect_ratio === '1:1' && value === '4K') return '1:1 cannot generate 4K'
          if ((v.aspect_ratio === '5:4' || v.aspect_ratio === '4:5') && value !== '1K')
            return '5:4 and 4:5 only support 1K'
          return null
        },
      },
    ],
    buildInput: (v) =>
      compact({
        prompt: str(v.prompt),
        input_urls: arr(v.input_urls),
        aspect_ratio: str(v.aspect_ratio),
        resolution: str(v.resolution),
      }),
  },

  {
    id: 'seedream/5-lite-text-to-image',
    label: 'Seedream 5 Lite',
    vendor: 'ByteDance',
    kind: 'image',
    api: 'jobs',
    taskModel: 'seedream/5-lite-text-to-image',
    blurb: 'Realistic portraits and multilingual typography. The cheapest thing here at ~5.5 credits.',
    tags: ['text→image', '2K / 3K / 4K', 'budget'],
    // Measured: 5.5 credits at basic / 1:1.
    estCredits: (v) => (v.quality === 'ultra' ? 16 : v.quality === 'high' ? 10 : 5.5),
    maxVariations: 6,
    fields: [
      PROMPT(2995, 'Describe the shot…'),
      {
        type: 'enum',
        key: 'aspect_ratio',
        label: 'Aspect ratio',
        values: ['1:1', '4:3', '3:4', '2:3', '3:2', '16:9', '9:16', '21:9'],
        default: '1:1',
        layout: 'chips',
        required: true,
      },
      {
        type: 'enum',
        key: 'quality',
        label: 'Quality',
        values: ['basic', 'high', 'ultra'],
        default: 'basic',
        layout: 'chips',
        required: true,
        hint: 'basic → 2K · high → 3K · ultra → 4K',
      },
      {
        type: 'enum',
        key: 'output_format',
        label: 'Format',
        values: ['png', 'jpeg'],
        default: 'png',
        layout: 'chips',
      },
    ],
    buildInput: (v) =>
      compact({
        prompt: str(v.prompt),
        aspect_ratio: str(v.aspect_ratio) ?? '1:1',
        quality: str(v.quality) ?? 'basic',
        output_format: str(v.output_format),
      }),
  },

  // ============================================================== VIDEO

  {
    id: 'minimax-h3',
    label: 'Minimax H3',
    vendor: 'MiniMax',
    kind: 'video',
    api: 'jobs',
    /*
      Three separate kie.ai models behind one UI entry, chosen by `mode`.
      All three IDs validated live. The backend also infers a mode from what
      you send — posting to image-to-video with no frame answers
      "aspect_ratio is required for text-to-video" — so the mode picker and the
      payload have to agree, which is what visibleWhen enforces below.
    */
    taskModel: (v: Values) =>
      v.mode === 'image'
        ? 'minimax-h3/image-to-video'
        : v.mode === 'reference'
          ? 'minimax-h3/reference-to-video'
          : 'minimax-h3/text-to-video',
    animateDefaults: { mode: 'image' },
    blurb:
      'Three modes in one model. Text→video from a prompt, Image→video from a start frame, or Reference→video where a character image and a voiceover drive the performance.',
    tags: ['text→video', 'image→video', 'reference→video', '2K'],
    /*
      The rate depends on the mode, which cost us a 40% over-quote to learn.

      Image mode bills a flat 16/sec at 768P. Measured 2026-08-11 (10s → 160
      ×2, 15s → 240 ×3) and confirmed 2026-08-14 (5s → 80.0). Perfectly linear.

      The older figures — 768P 22.5/sec, 2K 36.5/sec (4s/768P → 90, 8s/768P →
      180, 4s/2K → 146) — came from short *reference*-mode clips and stand for
      that mode only. 2K image mode is still unmeasured, so it carries the
      reference rate and may over-quote in turn; read creditsConsumed after a
      run rather than trusting it.

      Note kie.ai's own defaults (15s / 2K) would cost ~548 a run — the
      defaults below are deliberately lower.
    */
    estCredits: (v) => {
      const seconds = typeof v.duration === 'number' ? v.duration : 6
      const is2K = v.resolution === '2K'
      const perSecond = is2K ? 36.5 : v.mode === 'image' ? 16 : 22.5
      return Math.round(seconds * perSecond)
    },
    maxVariations: 3,
    fields: [
      {
        type: 'enum',
        key: 'mode',
        label: 'Mode',
        values: ['text', 'image', 'reference'],
        default: 'reference',
        layout: 'chips',
        required: true,
        hint: 'text→video · image→video · reference→video',
      },
      PROMPT(7000, 'Describe the shot…'),

      // ---- image→video
      {
        type: 'files',
        key: 'first_frame_url',
        label: 'Start frame',
        accept: 'image',
        max: 1,
        required: true,
        hint: 'The video opens on this image',
        visibleWhen: (v) => v.mode === 'image',
      },
      {
        type: 'files',
        key: 'last_frame_url',
        label: 'End frame',
        accept: 'image',
        max: 1,
        hint: 'Optional — drives a transformation between two frames',
        visibleWhen: (v) => v.mode === 'image',
      },

      // ---- reference→video
      {
        type: 'files',
        key: 'reference_image_urls',
        label: 'Character / image references',
        accept: 'image',
        max: 6,
        hint: 'JPEG, PNG, WebP · 30MB each · referred to as "Image 1", "Image 2"…',
        visibleWhen: (v) => v.mode === 'reference',
      },
      {
        type: 'files',
        key: 'reference_audio_urls',
        label: 'Audio reference',
        accept: 'audio',
        max: 3,
        hint: 'MP3 or WAV · 15MB each · drives speech and singing',
        visibleWhen: (v) => v.mode === 'reference',
      },
      {
        type: 'files',
        key: 'reference_video_urls',
        label: 'Video references',
        accept: 'video',
        max: 3,
        hint: 'MP4 or MOV · 50MB each · transfers camera movement',
        visibleWhen: (v) => v.mode === 'reference',
      },

      // ---- shared
      {
        type: 'enum',
        key: 'aspect_ratio',
        label: 'Aspect ratio',
        values: ['adaptive', '9:16', '16:9', '1:1', '4:3', '3:4', '21:9'],
        default: '9:16',
        layout: 'chips',
        hint: 'adaptive follows the references',
        // image→video takes its ratio from the frame; sending one is rejected.
        visibleWhen: (v) => v.mode !== 'image',
        constrain: (v, value) =>
          v.mode === 'text' && value === 'adaptive'
            ? 'text→video has no reference to adapt to — pick a ratio'
            : null,
      },
      {
        type: 'enum',
        key: 'resolution',
        label: 'Resolution',
        values: ['768P', '2K'],
        default: '768P',
        layout: 'chips',
        hint: '2K costs ~1.6× per second',
      },
      {
        type: 'number',
        key: 'duration',
        label: 'Duration',
        min: 4,
        max: 15,
        step: 1,
        default: 6,
        unit: 's',
        required: true,
        hint: 'billed per second',
      },
    ],
    buildInput: (v) => {
      const base = {
        prompt: str(v.prompt),
        resolution: str(v.resolution),
        duration: num(v.duration) ?? 6,
      }
      if (v.mode === 'image') {
        // Note these are single strings, not arrays — an array is rejected.
        return compact({
          ...base,
          first_frame_url: arr(v.first_frame_url)?.[0],
          last_frame_url: arr(v.last_frame_url)?.[0],
        })
      }
      if (v.mode === 'reference') {
        return compact({
          ...base,
          reference_image_urls: arr(v.reference_image_urls),
          reference_audio_urls: arr(v.reference_audio_urls),
          reference_video_urls: arr(v.reference_video_urls),
          aspect_ratio: str(v.aspect_ratio),
        })
      }
      return compact({ ...base, aspect_ratio: str(v.aspect_ratio) })
    },
  },

  {
    id: 'bytedance/seedance-2-fast',
    label: 'Seedance 2.0 Fast',
    vendor: 'ByteDance',
    kind: 'video',
    api: 'jobs',
    taskModel: 'bytedance/seedance-2-fast',
    blurb: 'Same engine, ~half the cost, capped at 720p. The default for UGC volume testing.',
    tags: ['text→video', 'image→video', 'audio ref', '720p'],
    estCredits: 90,
    maxVariations: 4,
    fields: [
      PROMPT(20000, 'Describe the shot, the action, and any dialogue…'),
      { type: 'files', key: 'first_frame_url', label: 'First frame', accept: 'image', max: 1 },
      { type: 'files', key: 'last_frame_url', label: 'Last frame', accept: 'image', max: 1 },
      {
        type: 'files',
        key: 'reference_image_urls',
        label: 'Image references',
        accept: 'image',
        max: 9,
      },
      {
        type: 'files',
        key: 'reference_audio_urls',
        label: 'Audio reference',
        accept: 'audio',
        max: 3,
        hint: 'WAV or MP3 · 2–15s each',
      },
      {
        type: 'enum',
        key: 'aspect_ratio',
        label: 'Aspect ratio',
        values: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive'],
        default: '9:16',
        layout: 'chips',
      },
      {
        type: 'enum',
        key: 'resolution',
        label: 'Resolution',
        values: ['480p', '720p'],
        default: '720p',
        layout: 'chips',
      },
      {
        type: 'number',
        key: 'duration',
        label: 'Duration',
        min: 4,
        max: 15,
        step: 1,
        default: 5,
        unit: 's',
      },
      { type: 'bool', key: 'generate_audio', label: 'Generate audio', default: true },
    ],
    buildInput: (v) =>
      compact({
        prompt: str(v.prompt),
        first_frame_url: arr(v.first_frame_url)?.[0],
        last_frame_url: arr(v.last_frame_url)?.[0],
        reference_image_urls: arr(v.reference_image_urls),
        reference_audio_urls: arr(v.reference_audio_urls),
        aspect_ratio: str(v.aspect_ratio),
        resolution: str(v.resolution),
        duration: num(v.duration),
        generate_audio: v.generate_audio,
      }),
  },

  {
    id: 'kling/v3-turbo-image-to-video',
    label: 'Kling V3 Turbo',
    vendor: 'Kling',
    kind: 'video',
    api: 'jobs',
    taskModel: 'kling/v3-turbo-image-to-video',
    blurb: 'Image→video only, and fast. Best value for animating a still you already like.',
    tags: ['image→video', 'fast', '1080p'],
    estCredits: 70,
    maxVariations: 4,
    fields: [
      PROMPT(2500, 'Describe how the image should move…'),
      {
        type: 'files',
        key: 'image_urls',
        label: 'Source image',
        accept: 'image',
        max: 1,
        required: true,
        hint: 'Required · JPEG or PNG · 10MB max',
      },
      {
        type: 'enum',
        key: 'resolution',
        label: 'Resolution',
        values: ['720p', '1080p'],
        default: '1080p',
        layout: 'chips',
      },
      {
        type: 'number',
        key: 'duration',
        label: 'Duration',
        min: 3,
        max: 15,
        step: 1,
        default: 5,
        unit: 's',
      },
    ],
    buildInput: (v) =>
      compact({
        prompt: str(v.prompt),
        image_urls: arr(v.image_urls),
        resolution: str(v.resolution) ?? '1080p',
        duration: String(num(v.duration) ?? 5),
      }),
  },

  {
    id: 'kling-4.0',
    label: 'Kling 4.0',
    vendor: 'Kling',
    kind: 'video',
    api: 'jobs',
    /*
      Two kie.ai models behind one UI entry, chosen by `mode`. Both IDs
      validated live 2026-10-23 (empty input → "This field is required"; a
      made-up kling-4.0 ID → 422 "not supported").

      keyframes → kling-4.0/keyframe-to-video. First frame, up to 8 middle
        keyframes, last frame — or none of them, which is plain text→video.
      reference → kling-4.0/reference-to-video. Up to 10 images, 5 videos and
        3 voices, all mentioned in the prompt by name.

      The reference model also takes `elements` (named multi-view subjects).
      Not exposed: the rail has no control for a named group of 2–4 images,
      and the image references cover the common case.
    */
    taskModel: (v: Values) =>
      v.mode === 'reference' ? 'kling-4.0/reference-to-video' : 'kling-4.0/keyframe-to-video',
    animateDefaults: { mode: 'keyframes' },
    blurb:
      'Keyframes: first frame, up to 8 in-between frames and a last frame in one 3–30s shot. Or references: up to 10 images, 5 videos and 3 voices, called by name in the prompt.',
    tags: ['text→video', 'keyframes', 'reference→video', 'voice ref', '1080p', 'trial'],
    /*
      kie.ai's QUOTED rates (2026-10-23), not measured — nothing billed on our
      key yet, and Kling V3 Turbo was quoted ~70 and billed 112.5. Replace
      these with creditsConsumed after the first runs.

        no video input:   720p 28.5/s · 1080p 42.5/s × output
        with video input: 720p 17/s   · 1080p 25.5/s × max(2 × output, input + output)

      The input length is read locally on upload; if it couldn't be, assume
      30s per clip (the per-clip max) so we over-quote rather than under.
    */
    estCredits: (v) => {
      const hd = v.resolution === '1080p'
      const out = typeof v.duration === 'number' ? v.duration : 5
      const videos = v.mode === 'reference' ? arr(v.video_urls) : undefined
      if (!videos) return Math.round(out * (hd ? 42.5 : 28.5))
      const input = num(v.video_urls_seconds) ?? videos.length * 30
      return Math.round(Math.max(2 * out, input + out) * (hd ? 25.5 : 17))
    },
    maxVariations: 3,
    fields: [
      {
        type: 'enum',
        key: 'mode',
        label: 'Mode',
        values: ['keyframes', 'reference'],
        default: 'keyframes',
        layout: 'chips',
        required: true,
        hint: 'keyframes (no frames = text→video) · reference→video',
      },
      // The API rejects the whole request on an @mention it can't match — see crossCheck.
      PROMPT(8000, 'Describe the shot. Mention attached assets by name — @first_frame, @image_1…'),

      // ---- keyframes
      {
        type: 'files',
        key: 'first_frame_url',
        label: 'First frame',
        accept: 'image',
        max: 1,
        hint: 'Optional · mention as @first_frame · sets the aspect ratio',
        visibleWhen: (v) => v.mode !== 'reference',
      },
      {
        type: 'files',
        key: 'keyframe_urls',
        label: 'Middle keyframes',
        accept: 'image',
        max: 8,
        hint: 'In order · @keyframe_1, @keyframe_2… · short clips take fewer (5s → 6 frames total)',
        visibleWhen: (v) => v.mode !== 'reference',
      },
      {
        type: 'files',
        key: 'last_frame_url',
        label: 'Last frame',
        accept: 'image',
        max: 1,
        hint: 'Optional · mention as @last_frame',
        visibleWhen: (v) => v.mode !== 'reference',
      },

      // ---- reference→video
      {
        type: 'files',
        key: 'image_urls',
        label: 'Image references',
        accept: 'image',
        max: 10,
        hint: 'Mention as @image_1, @image_2… · each side ≥300px, ratio 0.4–2.5',
        visibleWhen: (v) => v.mode === 'reference',
      },
      {
        type: 'files',
        key: 'video_urls',
        label: 'Video references',
        accept: 'video',
        max: 5,
        hint: 'Mention as @video_1… · 2–30s each · their length is billed too',
        visibleWhen: (v) => v.mode === 'reference',
      },
      {
        type: 'bool',
        key: 'keep_original_sound',
        label: 'Keep the reference video’s sound',
        default: false,
        visibleWhen: (v) => v.mode === 'reference' && !!arr(v.video_urls),
      },
      {
        type: 'files',
        key: 'voice_urls',
        label: 'Voice references',
        accept: 'audio',
        max: 3,
        /*
          Sent as `voices` named Voice1, Voice2… — the API wants a name per
          voice, the rail has no per-file name box, and fixed names are easier
          to remember than ones editors invent. A voice reference is a timbre
          sample, not a VO to lipsync to; that is untested on this model.
        */
        hint: 'Mention as @Voice1, @Voice2… · a timbre sample, not a VO to sync to · upload snaps Duration to the clip, reset it after',
        visibleWhen: (v) => v.mode === 'reference',
      },

      // ---- shared
      {
        type: 'enum',
        key: 'aspect_ratio',
        label: 'Aspect ratio',
        values: ['auto', '9:16', '16:9', '1:1', '21:9'],
        default: '9:16',
        layout: 'chips',
        hint: 'No 4:5 or 3:4 on this model',
        // With any frame attached, the output follows the first frame instead.
        visibleWhen: (v) =>
          v.mode === 'reference' ||
          !(arr(v.first_frame_url) || arr(v.keyframe_urls) || arr(v.last_frame_url)),
      },
      {
        type: 'enum',
        key: 'resolution',
        label: 'Resolution',
        values: ['720p', '1080p'],
        default: '720p',
        layout: 'chips',
        hint: '1080p costs ~1.5× per second',
      },
      {
        type: 'number',
        key: 'duration',
        label: 'Duration',
        min: 3,
        max: 30,
        step: 1,
        default: 5,
        unit: 's',
        required: true,
        hint: 'billed per second',
      },
    ],
    crossCheck: (v) => {
      const errors: string[] = []
      const prompt = typeof v.prompt === 'string' ? v.prompt : ''
      const n = (x: unknown) => arr(x)?.length ?? 0
      const known: string[] = []
      if (v.mode === 'reference') {
        for (let i = 1; i <= n(v.image_urls); i++) known.push(`image_${i}`)
        for (let i = 1; i <= n(v.video_urls); i++) known.push(`video_${i}`)
        for (let i = 1; i <= n(v.voice_urls); i++) known.push(`Voice${i}`)
      } else {
        if (n(v.first_frame_url)) known.push('first_frame')
        for (let i = 1; i <= n(v.keyframe_urls); i++) known.push(`keyframe_${i}`)
        if (n(v.last_frame_url)) known.push('last_frame')
        // The duration caps how many frames one clip can hold.
        const seconds = typeof v.duration === 'number' ? v.duration : 5
        const cap = Math.min(seconds + 1, 10)
        const frames = n(v.first_frame_url) + n(v.keyframe_urls) + n(v.last_frame_url)
        if (frames > cap)
          errors.push(`A ${seconds}s clip holds at most ${cap} frames — you have ${frames}. Lengthen it or drop a keyframe.`)
      }
      // Names are letters, digits, underscore (and CJK); voice names match
      // case-insensitively, so compare lowercased throughout.
      const lower = new Set(known.map((k) => k.toLowerCase()))
      const mentions = [...prompt.matchAll(/@([一-龥A-Za-z0-9_]+)/g)].map((m) => m[1])
      const unknown = [...new Set(mentions.filter((m) => !lower.has(m.toLowerCase())))]
      if (unknown.length)
        errors.push(
          `Kling rejects the request if a mention has nothing attached: ${unknown.map((u) => '@' + u).join(', ')}` +
            (known.length ? ` (attached: ${known.map((k) => '@' + k).join(', ')})` : ' (nothing attached)'),
        )
      return errors
    },
    buildInput: (v) => {
      const base = {
        prompt: str(v.prompt),
        resolution: str(v.resolution) ?? '720p',
        duration: num(v.duration) ?? 5,
      }
      if (v.mode === 'reference') {
        const voices = arr(v.voice_urls)?.map((url, i) => ({ name: `Voice${i + 1}`, audio_url: url }))
        const videos = arr(v.video_urls)
        return compact({
          ...base,
          aspect_ratio: str(v.aspect_ratio),
          image_urls: arr(v.image_urls),
          video_urls: videos,
          keep_original_sound: videos ? v.keep_original_sound : undefined,
          voices,
        })
      }
      const first = arr(v.first_frame_url)?.[0]
      const keyframes = arr(v.keyframe_urls)
      const last = arr(v.last_frame_url)?.[0]
      return compact({
        ...base,
        // Ignored once a frame is attached, so don't send it then.
        aspect_ratio: first || keyframes || last ? undefined : str(v.aspect_ratio),
        first_frame_url: first,
        keyframe_urls: keyframes,
        last_frame_url: last,
      })
    },
  },

  {
    id: 'wan/3-0-video',
    label: 'Wan 3.0',
    vendor: 'Alibaba',
    kind: 'video',
    api: 'jobs',
    /*
      Two kie.ai models behind one UI entry, chosen by `tier`. Both IDs
      validated live 2026-10-23 with an empty-input probe ("prompt or media is
      required"). Their input schemas are identical — Prime is a quality tier,
      not a different contract.

      Unlike Minimax H3, the mode does NOT pick the model: Wan infers it from
      what you send. The mode picker exists because frames and references are
      mutually exclusive in kie.ai's schema ("Cannot be provided together"),
      and visibleWhen is what keeps the payload on one side of that line.
    */
    taskModel: (v: Values) =>
      v.tier === 'prime' ? 'wan/3-0-video-prime' : 'wan/3-0-video',
    animateDefaults: { mode: 'frames' },
    blurb:
      'Start + end frames at up to 1080p — the transformation shot Seedance caps at 720p. Up to 10 image references, native audio, 2–30s in one call. Cheapest at 720p.',
    tags: ['text→video', 'start + end frame', 'up to 10 refs', '1080p', 'trial'],
    /*
      kie.ai's QUOTED rates (2026-10-23), not measured — no Wan 3.0 render has
      been billed on our key yet, and kie-core shows quotes miss both ways
      (Kling quoted ~70, billed 112.5). Read creditsConsumed after the first
      runs and replace these.

        standard: 480P 8/s  · 720P 16/s   · 1080P 32/s
        prime:    480P 12.2/s · 720P 25.2/s · 1080P 50.4/s

      Billing is (input video duration + output duration) × rate, so attached
      reference videos are billed too. Their length is read locally on upload
      (`reference_video_urls_seconds`); if it couldn't be read, the estimate
      assumes the 15s maximum and over-quotes rather than under.
      Unknown: whether `audio: true` (the default) costs extra — some older
      Wan models charge double for audio.
    */
    estCredits: (v) => {
      const rates: Record<string, Record<string, number>> = {
        standard: { '480P': 8, '720P': 16, '1080P': 32 },
        prime: { '480P': 12.2, '720P': 25.2, '1080P': 50.4 },
      }
      const perSecond = rates[v.tier === 'prime' ? 'prime' : 'standard'][
        typeof v.resolution === 'string' && v.resolution in rates.standard ? v.resolution : '720P'
      ]
      const out = typeof v.duration === 'number' ? v.duration : 5
      const inputVideo =
        v.mode === 'reference' && arr(v.reference_video_urls)
          ? (num(v.reference_video_urls_seconds) ?? 15)
          : 0
      return Math.round((out + inputVideo) * perSecond)
    },
    maxVariations: 3,
    fields: [
      {
        type: 'enum',
        key: 'tier',
        label: 'Tier',
        values: ['standard', 'prime'],
        default: 'standard',
        layout: 'chips',
        hint: 'prime is the quality tier at ~1.6× the price',
      },
      {
        type: 'enum',
        key: 'mode',
        label: 'Mode',
        values: ['text', 'frames', 'reference'],
        default: 'frames',
        layout: 'chips',
        required: true,
        hint: 'text→video · start/end frames · reference→video',
      },
      PROMPT(20000, 'Describe the shot, the action, and any dialogue…'),

      // ---- start/end frames
      {
        type: 'files',
        key: 'first_frame_url',
        label: 'Start frame',
        accept: 'image',
        max: 1,
        required: true,
        hint: 'The video opens on this image · JPEG, PNG (no transparency), WebP · 20MB',
        visibleWhen: (v) => v.mode === 'frames',
      },
      {
        type: 'files',
        key: 'last_frame_url',
        label: 'End frame',
        accept: 'image',
        max: 1,
        hint: 'Optional — drives a transformation between two frames',
        visibleWhen: (v) => v.mode === 'frames',
      },

      // ---- reference→video
      {
        type: 'files',
        key: 'reference_image_urls',
        label: 'Image references',
        accept: 'image',
        max: 10,
        hint: 'Pack shot, avatar… · referred to as "Image1", "Image2"… in the prompt',
        visibleWhen: (v) => v.mode === 'reference',
      },
      {
        type: 'files',
        key: 'reference_video_urls',
        label: 'Video references',
        accept: 'video',
        max: 5,
        hint: 'MP4 or MOV · 1–15s each, 15s total · their length is billed too',
        visibleWhen: (v) => v.mode === 'reference',
      },
      {
        type: 'files',
        key: 'reference_audio_urls',
        label: 'Audio reference',
        accept: 'audio',
        max: 5,
        /*
          Accepting audio is not lipsync. Untested whether Wan 3.0 actually
          syncs mouths to a supplied VO — verify by cross-correlating the
          output audio against the source before relying on it. Minimax H3 is
          the measured option for VO-driven performances.
        */
        hint: 'WAV or MP3 · 1–15s each · lipsync to a VO is unverified — use Minimax H3 for that',
        visibleWhen: (v) => v.mode === 'reference',
      },

      // ---- shared
      {
        type: 'enum',
        key: 'aspect_ratio',
        label: 'Aspect ratio',
        values: ['adaptive', '9:16', '16:9', '1:1', '3:4', '4:3'],
        default: 'adaptive',
        layout: 'chips',
        hint: 'No 4:5 — pick 3:4 and crop · adaptive follows the frame or references',
        constrain: (v, value) =>
          v.mode === 'text' && value === 'adaptive'
            ? 'text→video has no reference to adapt to — pick a ratio'
            : null,
      },
      {
        type: 'enum',
        key: 'resolution',
        label: 'Resolution',
        values: ['480P', '720P', '1080P'],
        // kie.ai defaults to 1080P; 720P is where Wan undercuts Seedance.
        default: '720P',
        layout: 'chips',
        hint: '1080P costs 2× per second',
      },
      {
        type: 'number',
        key: 'duration',
        label: 'Duration',
        min: 2,
        max: 30,
        step: 1,
        default: 5,
        unit: 's',
        required: true,
        hint: 'billed per second · with video references, their length + this ≤ 30s',
      },
      { type: 'bool', key: 'audio', label: 'Generate audio', default: true },
    ],
    buildInput: (v) => {
      const base = {
        prompt: str(v.prompt),
        aspect_ratio: str(v.aspect_ratio),
        resolution: str(v.resolution) ?? '720P',
        duration: num(v.duration) ?? 5,
        audio: v.audio,
      }
      if (v.mode === 'frames') {
        // Single strings, not arrays — per the schema.
        return compact({
          ...base,
          first_frame_url: arr(v.first_frame_url)?.[0],
          last_frame_url: arr(v.last_frame_url)?.[0],
        })
      }
      if (v.mode === 'reference') {
        return compact({
          ...base,
          reference_image_urls: arr(v.reference_image_urls),
          reference_video_urls: arr(v.reference_video_urls),
          reference_audio_urls: arr(v.reference_audio_urls),
        })
      }
      return compact(base)
    },
  },

  {
    id: 'veo3',
    label: 'Veo 3.1',
    vendor: 'Google',
    kind: 'video',
    // Veo does NOT use the unified jobs API — different endpoint, flat body.
    api: 'veo',
    taskModel: (v: Values) => str(v.tier) ?? 'veo3_fast',
    blurb: 'Native synchronised audio and the strongest physical realism. Runs on its own endpoint.',
    tags: ['text→video', 'image→video', 'native audio', '1080p'],
    estCredits: 150,
    maxVariations: 3,
    fields: [
      PROMPT(5000, 'Describe the shot, the action, and any dialogue…'),
      {
        type: 'enum',
        key: 'tier',
        label: 'Tier',
        values: ['veo3_fast', 'veo3', 'veo3_lite'],
        default: 'veo3_fast',
        layout: 'chips',
        hint: 'fast is the workhorse · veo3 is the quality tier',
      },
      {
        type: 'files',
        key: 'imageUrls',
        label: 'Image references',
        accept: 'image',
        max: 2,
        hint: 'One image = start frame. Two = first and last frame.',
      },
      {
        type: 'enum',
        key: 'aspect_ratio',
        label: 'Aspect ratio',
        values: ['16:9', '9:16', 'Auto'],
        default: '9:16',
        layout: 'chips',
      },
      {
        type: 'enum',
        key: 'resolution',
        label: 'Resolution',
        values: ['720p', '1080p', '4k'],
        default: '1080p',
        layout: 'chips',
      },
      {
        type: 'enum',
        key: 'duration',
        label: 'Duration',
        values: ['4', '6', '8'],
        default: '8',
        layout: 'chips',
      },
      {
        type: 'bool',
        key: 'enableTranslation',
        label: 'Auto-translate prompt to English',
        default: false,
      },
    ],
    // For the veo API these become TOP-LEVEL body fields, not nested under `input`.
    buildInput: (v) =>
      compact({
        prompt: str(v.prompt),
        imageUrls: arr(v.imageUrls),
        aspect_ratio: str(v.aspect_ratio),
        resolution: str(v.resolution),
        duration: Number(v.duration ?? 8),
        enableTranslation: v.enableTranslation,
      }),
  },
]

// ---------------------------------------------------------------- lookups

export const MODELS_BY_ID = new Map(MODELS.map((m) => [m.id, m]))

export function getModel(id: string): ModelDef | undefined {
  return MODELS_BY_ID.get(id)
}

export function modelsFor(kind: OutputKind): ModelDef[] {
  return MODELS.filter((m) => m.kind === kind)
}

export const DEFAULT_MODEL: Record<OutputKind, string> = {
  image: 'nano-banana-2',
  video: 'minimax-h3',
}

/** Resolves the literal kie.ai model string for a set of form values. */
export function resolveTaskModel(m: ModelDef, v: Values): string {
  return typeof m.taskModel === 'function' ? m.taskModel(v) : m.taskModel
}

/**
 * Estimated credits for one run at the current settings. Video models bill by
 * duration and resolution, so this has to be evaluated against the values
 * rather than read off a constant.
 */
export function estimateCredits(m: ModelDef, v: Values): number {
  return typeof m.estCredits === 'function' ? m.estCredits(v) : m.estCredits
}

/** Seeds a fresh value set from a model's field defaults. */
export function defaultValues(m: ModelDef): Values {
  const v: Values = {}
  for (const f of m.fields) {
    if (f.type === 'enum' && f.default !== undefined) v[f.key] = f.default
    else if (f.type === 'number' && f.default !== undefined) v[f.key] = f.default
    else if (f.type === 'bool' && f.default !== undefined) v[f.key] = f.default
  }
  return v
}

/**
 * Which field on a video model should receive an image handed over from the
 * "Animate" action. Ordered by preference.
 */
export function animateTargetField(m: ModelDef): string | undefined {
  const order = [
    'first_frame_url',
    'image_urls',
    'image_url',
    'input_urls',
    'imageUrls',
    'reference_image_urls',
  ]
  // Evaluate against the values Animate will actually apply, so a mode-driven
  // model is asked about the fields that will be visible, not its defaults.
  const values = { ...defaultValues(m), ...(m.animateDefaults ?? {}) }
  const usable = visibleFields(m, values)
  for (const key of order) {
    if (usable.some((f) => f.type === 'files' && f.key === key && f.accept === 'image')) return key
  }
  return usable.find((f) => f.type === 'files' && f.accept === 'image')?.key
}

/** The fields on show for the current values — hidden ones don't apply. */
export function visibleFields(m: ModelDef, v: Values) {
  return m.fields.filter((f) => f.visibleWhen?.(v) ?? true)
}

/** Validates values against a model's field defs. Returns human-readable errors. */
export function validate(m: ModelDef, v: Values): string[] {
  const errors: string[] = []
  // Only what's on screen: a hidden field is neither required nor sent.
  for (const f of visibleFields(m, v)) {
    const val = v[f.key]
    const empty =
      val === undefined ||
      val === '' ||
      (Array.isArray(val) && val.length === 0)

    if ('required' in f && f.required && empty) {
      errors.push(`${f.label} is required`)
      continue
    }
    if (empty) continue

    if (f.type === 'textarea' && f.maxLength && String(val).length > f.maxLength) {
      errors.push(`${f.label} exceeds ${f.maxLength.toLocaleString()} characters`)
    }
    if (f.type === 'number' && typeof val === 'number' && (val < f.min || val > f.max)) {
      errors.push(`${f.label} must be between ${f.min} and ${f.max}`)
    }
    if (f.type === 'enum' && f.constrain && typeof val === 'string') {
      const msg = f.constrain(v, val)
      if (msg) errors.push(msg)
    }
    if (f.type === 'files' && Array.isArray(val) && val.length > f.max) {
      errors.push(`${f.label} accepts at most ${f.max} file${f.max === 1 ? '' : 's'}`)
    }
  }
  if (m.crossCheck) errors.push(...m.crossCheck(v))
  return errors
}
