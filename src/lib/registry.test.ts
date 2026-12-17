import { describe, expect, it } from 'vitest'
import { estimateCredits, getModel, resolveTaskModel, validate } from './registry'
import type { ModelDef } from './types'

/**
 * Contract tests for GPT Image 2.5 Flare.
 *
 * Every expectation below was measured against the live kie.ai API on
 * 2026-09-16, not read off kie.ai's docs — in two places the docs are wrong.
 * The point of these tests is that the next person to touch this entry cannot
 * quietly copy GPT Image 2's rules across, because 2.5 has different ones.
 */

const flare = getModel('gpt-image-2-5-flare') as ModelDef
const gpt2 = getModel('gpt-image-2') as ModelDef

const aspectValues = (m: ModelDef): string[] => {
  const f = m.fields.find((x) => x.key === 'aspect_ratio')
  return f && f.type === 'enum' ? f.values : []
}

describe('GPT Image 2.5 Flare', () => {
  it('is registered as an image model on the jobs contract', () => {
    expect(flare).toBeDefined()
    expect(flare.kind).toBe('image')
    expect(flare.api).toBe('jobs')
  })

  it('routes to text-to-image bare and to image-to-image once a reference lands', () => {
    expect(resolveTaskModel(flare, { prompt: 'x' })).toBe('gpt-image-2-5-flare-text-to-image')
    expect(resolveTaskModel(flare, { prompt: 'x', input_urls: ['https://a/b.png'] })).toBe(
      'gpt-image-2-5-flare-image-to-image',
    )
  })

  // The one real regression vs GPT Image 2, and the one that would cost a run:
  // 4:5 is the usual feed-ad ratio and the API rejects it outright here.
  it('does not offer 4:5 or 5:4 — the API rejects them', () => {
    expect(aspectValues(flare)).not.toContain('4:5')
    expect(aspectValues(flare)).not.toContain('5:4')
    // GPT Image 2 still has them, so the fallback for a 4:5 job is real.
    expect(aspectValues(gpt2)).toContain('4:5')
  })

  it('allows the 4K combinations GPT Image 2 forbids', () => {
    // Measured: both return a real 2880×2880 and bill the 4K price.
    expect(validate(flare, { prompt: 'x', aspect_ratio: 'auto', resolution: '4K' })).toEqual([])
    expect(validate(flare, { prompt: 'x', aspect_ratio: '1:1', resolution: '4K' })).toEqual([])
    // ...while GPT Image 2 still refuses them.
    expect(validate(gpt2, { prompt: 'x', aspect_ratio: 'auto', resolution: '4K' })).not.toEqual([])
    expect(validate(gpt2, { prompt: 'x', aspect_ratio: '1:1', resolution: '4K' })).not.toEqual([])
  })

  it('accepts 9:8 at 4K despite kie.ai documenting it as 1K-only', () => {
    // Measured 3024×2688 at the 4K price. Do not add a constraint here.
    expect(validate(flare, { prompt: 'x', aspect_ratio: '9:8', resolution: '4K' })).toEqual([])
  })

  it('sends the background parameter, and omits it when unset', () => {
    expect(
      flare.buildInput({ prompt: 'x', aspect_ratio: '1:1', background: 'transparent' }),
    ).toMatchObject({ background: 'transparent' })
    expect(flare.buildInput({ prompt: 'x', aspect_ratio: '1:1' })).not.toHaveProperty('background')
  })

  it('never sends an empty reference array', () => {
    expect(flare.buildInput({ prompt: 'x', input_urls: [] })).not.toHaveProperty('input_urls')
  })

  it('quotes the measured credit cost', () => {
    expect(estimateCredits(flare, { resolution: '1K' })).toBe(6)
    expect(estimateCredits(flare, { resolution: '4K' })).toBe(16)
    // 2K is unmeasured and must quote high rather than under-quote.
    expect(estimateCredits(flare, { resolution: '2K' })).toBe(16)
  })

  it('still requires a prompt', () => {
    expect(validate(flare, { aspect_ratio: '1:1' })).toContain('Prompt is required')
  })
})

describe('image credit estimates track the measured rates', () => {
  it('scales GPT Image 2 and Nano Banana 2 by resolution', () => {
    expect(estimateCredits(gpt2, { resolution: '1K' })).toBe(6)
    expect(estimateCredits(gpt2, { resolution: '4K' })).toBe(16)
    const nb2 = getModel('nano-banana-2') as ModelDef
    expect(estimateCredits(nb2, { resolution: '1K' })).toBe(8)
    expect(estimateCredits(nb2, { resolution: '4K' })).toBe(18)
  })
})
