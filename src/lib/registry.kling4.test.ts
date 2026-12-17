import { describe, expect, it } from 'vitest'
import {
  animateTargetField,
  estimateCredits,
  getModel,
  modelsFor,
  resolveTaskModel,
  validate,
  visibleFields,
} from './registry'
import type { ModelDef } from './types'

/**
 * Contract tests for Kling 4.0.
 *
 * Both model IDs were validated live 2026-10-23. The credit figures are
 * kie.ai's quotes, not measured — when the first runs bill, update the rates
 * in the registry and the numbers here together.
 */

const k4 = getModel('kling-4.0') as ModelDef
const wan = getModel('wan/3-0-video') as ModelDef

describe('Kling 4.0', () => {
  it('is registered as a video model on the jobs contract', () => {
    expect(k4).toBeDefined()
    expect(k4.kind).toBe('video')
    expect(k4.api).toBe('jobs')
    expect(modelsFor('video')).toContain(k4)
  })

  it('routes the mode to the keyframe or reference model', () => {
    expect(resolveTaskModel(k4, { mode: 'keyframes' })).toBe('kling-4.0/keyframe-to-video')
    expect(resolveTaskModel(k4, {})).toBe('kling-4.0/keyframe-to-video')
    expect(resolveTaskModel(k4, { mode: 'reference' })).toBe('kling-4.0/reference-to-video')
  })

  it('sends frames as strings and keyframes as an ordered array', () => {
    const input = k4.buildInput({
      mode: 'keyframes',
      prompt: 'x',
      duration: 8,
      aspect_ratio: '9:16',
      first_frame_url: ['https://a/f.png'],
      keyframe_urls: ['https://a/k1.png', 'https://a/k2.png'],
      last_frame_url: ['https://a/l.png'],
    })
    expect(input).toMatchObject({
      first_frame_url: 'https://a/f.png',
      keyframe_urls: ['https://a/k1.png', 'https://a/k2.png'],
      last_frame_url: 'https://a/l.png',
    })
    // The output follows the first frame, so the ratio is not sent.
    expect(input).not.toHaveProperty('aspect_ratio')
  })

  it('sends the aspect ratio for plain text→video', () => {
    expect(k4.buildInput({ mode: 'keyframes', prompt: 'x', aspect_ratio: '9:16' })).toMatchObject({
      aspect_ratio: '9:16',
    })
  })

  it('names voices Voice1, Voice2… and never leaks keyframe fields into reference mode', () => {
    const input = k4.buildInput({
      mode: 'reference',
      prompt: '@Voice1 talks about @image_1',
      image_urls: ['https://a/p.png'],
      voice_urls: ['https://a/v1.mp3', 'https://a/v2.mp3'],
      first_frame_url: ['https://a/f.png'],
      keep_original_sound: true,
    })
    expect(input.voices).toEqual([
      { name: 'Voice1', audio_url: 'https://a/v1.mp3' },
      { name: 'Voice2', audio_url: 'https://a/v2.mp3' },
    ])
    expect(input).not.toHaveProperty('first_frame_url')
    // keep_original_sound only means something with a reference video.
    expect(input).not.toHaveProperty('keep_original_sound')
  })

  it('never sends the measured seconds helper', () => {
    const input = k4.buildInput({
      mode: 'reference',
      prompt: 'x',
      video_urls: ['https://a/v.mp4'],
      video_urls_seconds: 6,
    })
    expect(input).not.toHaveProperty('video_urls_seconds')
  })

  it('blocks an @mention that has nothing attached', () => {
    const errs = validate(k4, {
      mode: 'reference',
      prompt: 'Hold @image_2 up',
      duration: 5,
      image_urls: ['https://a/p.png'],
    })
    expect(errs.join()).toContain('@image_2')
    expect(
      validate(k4, { mode: 'reference', prompt: 'Hold @image_1, voiced by @voice1', duration: 5,
        image_urls: ['https://a/p.png'], voice_urls: ['https://a/v.mp3'] }),
    ).toEqual([])
    expect(
      validate(k4, { mode: 'keyframes', prompt: 'from @first_frame to @last_frame', duration: 5,
        first_frame_url: ['https://a/f.png'] }),
    ).not.toEqual([])
  })

  it('caps total frames by duration', () => {
    const frames = (k: number) => Array.from({ length: k }, (_, i) => `https://a/k${i}.png`)
    // 5s holds 6 frames: first + 4 + last fits, first + 5 + last does not.
    const base = { mode: 'keyframes', prompt: 'x', duration: 5,
      first_frame_url: ['https://a/f.png'], last_frame_url: ['https://a/l.png'] }
    expect(validate(k4, { ...base, keyframe_urls: frames(4) })).toEqual([])
    expect(validate(k4, { ...base, keyframe_urls: frames(5) })).not.toEqual([])
    // 9s and up hold 10.
    expect(validate(k4, { ...base, duration: 9, keyframe_urls: frames(8) })).toEqual([])
  })

  it('hides the aspect ratio once a frame is attached', () => {
    const keys = (v: Record<string, unknown>) => visibleFields(k4, v as never).map((f) => f.key)
    expect(keys({ mode: 'keyframes' })).toContain('aspect_ratio')
    expect(keys({ mode: 'keyframes', first_frame_url: ['https://a/f.png'] })).not.toContain('aspect_ratio')
  })

  it('takes an Animate hand-off as the first frame', () => {
    expect(animateTargetField(k4)).toBe('first_frame_url')
  })

  it('quotes kie.ai’s rates, including the video-input rule', () => {
    expect(estimateCredits(k4, { duration: 5, resolution: '720p' })).toBe(143) // 142.5
    expect(estimateCredits(k4, { duration: 5, resolution: '1080p' })).toBe(213) // 212.5
    const ref = { mode: 'reference', duration: 10, resolution: '720p', video_urls: ['https://a/v.mp4'] }
    // kie.ai's examples: 10s out + 5s in bills 20s; + 15s in bills 25s.
    expect(estimateCredits(k4, { ...ref, video_urls_seconds: 5 })).toBe(340)
    expect(estimateCredits(k4, { ...ref, video_urls_seconds: 15 })).toBe(425)
    // Unmeasured length assumes 30s per clip.
    expect(estimateCredits(k4, ref)).toBe(680)
  })
})

describe('Wan 3.0 reads the measured reference-video length', () => {
  it('bills the real input length when it is known', () => {
    expect(
      estimateCredits(wan, {
        mode: 'reference', duration: 5, resolution: '720P',
        reference_video_urls: ['https://a/v.mp4'], reference_video_urls_seconds: 4,
      }),
    ).toBe(144)
  })
})
