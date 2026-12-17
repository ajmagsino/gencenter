import { describe, expect, it } from 'vitest'
import {
  animateTargetField,
  estimateCredits,
  getModel,
  modelsFor,
  resolveTaskModel,
  validate,
} from './registry'
import type { ModelDef } from './types'

/**
 * Contract tests for Wan 3.0.
 *
 * Both model IDs were validated live 2026-10-23. The credit figures are
 * kie.ai's quotes, not measured — when the first runs bill, update the rates
 * in the registry and the numbers here together.
 */

const wan = getModel('wan/3-0-video') as ModelDef

describe('Wan 3.0', () => {
  it('is registered as a video model on the jobs contract', () => {
    expect(wan).toBeDefined()
    expect(wan.kind).toBe('video')
    expect(wan.api).toBe('jobs')
    expect(modelsFor('video')).toContain(wan)
  })

  it('routes the tier to the standard or prime model', () => {
    expect(resolveTaskModel(wan, { tier: 'standard' })).toBe('wan/3-0-video')
    expect(resolveTaskModel(wan, {})).toBe('wan/3-0-video')
    expect(resolveTaskModel(wan, { tier: 'prime' })).toBe('wan/3-0-video-prime')
  })

  // kie.ai's schema forbids frames and references together.
  it('never sends frames and references in the same payload', () => {
    const all = {
      prompt: 'x',
      first_frame_url: ['https://a/f.png'],
      last_frame_url: ['https://a/l.png'],
      reference_image_urls: ['https://a/r.png'],
      reference_audio_urls: ['https://a/v.mp3'],
    }
    const frames = wan.buildInput({ ...all, mode: 'frames' })
    expect(frames).toMatchObject({
      first_frame_url: 'https://a/f.png',
      last_frame_url: 'https://a/l.png',
    })
    expect(frames).not.toHaveProperty('reference_image_urls')
    expect(frames).not.toHaveProperty('reference_audio_urls')

    const ref = wan.buildInput({ ...all, mode: 'reference' })
    expect(ref).toMatchObject({ reference_image_urls: ['https://a/r.png'] })
    expect(ref).not.toHaveProperty('first_frame_url')
    expect(ref).not.toHaveProperty('last_frame_url')

    const text = wan.buildInput({ ...all, mode: 'text' })
    expect(text).not.toHaveProperty('first_frame_url')
    expect(text).not.toHaveProperty('reference_image_urls')
  })

  it('requires a start frame in frames mode, and a ratio in text mode', () => {
    expect(validate(wan, { mode: 'frames', prompt: 'x', duration: 5 })).toContain(
      'Start frame is required',
    )
    expect(
      validate(wan, { mode: 'text', prompt: 'x', duration: 5, aspect_ratio: 'adaptive' }),
    ).not.toEqual([])
    expect(
      validate(wan, { mode: 'text', prompt: 'x', duration: 5, aspect_ratio: '9:16' }),
    ).toEqual([])
  })

  it('does not offer 4:5 — the API has no such ratio', () => {
    const f = wan.fields.find((x) => x.key === 'aspect_ratio')
    expect(f && f.type === 'enum' ? f.values : []).not.toContain('4:5')
  })

  it('takes an Animate hand-off as the start frame', () => {
    expect(animateTargetField(wan)).toBe('first_frame_url')
  })

  it('quotes kie.ai’s per-second rates by tier and resolution', () => {
    expect(estimateCredits(wan, { duration: 5, resolution: '720P' })).toBe(80)
    expect(estimateCredits(wan, { duration: 5, resolution: '1080P' })).toBe(160)
    expect(estimateCredits(wan, { duration: 5, resolution: '480P' })).toBe(40)
    expect(estimateCredits(wan, { tier: 'prime', duration: 5, resolution: '720P' })).toBe(126)
    expect(estimateCredits(wan, { tier: 'prime', duration: 5, resolution: '1080P' })).toBe(252)
  })

  it('over-quotes when reference videos are attached, since their length is billed', () => {
    expect(
      estimateCredits(wan, {
        mode: 'reference',
        duration: 5,
        resolution: '720P',
        reference_video_urls: ['https://a/v.mp4'],
      }),
    ).toBe(320)
  })
})
