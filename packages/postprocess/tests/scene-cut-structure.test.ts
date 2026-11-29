import { describe, expect, it } from 'vitest'
import { motionTruth, truthCases, type AnalyticMotionTruth } from './fixtures/analytic-motion.mjs'
import reference from './fixtures/scene-cut-reference.json'
import { measureSceneCut, classifySceneCut } from '../src/scene-cut'

function sample(truth: AnalyticMotionTruth, pixels: Uint8Array): number[] {
  const values: number[] = []
  for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) {
    const at = (Math.floor((y + .5) * truth.height / 18) * truth.width + Math.floor((x + .5) * truth.width / 32)) * 4
    for (let c = 0; c < 3; c++) values.push((pixels[at + c] ?? 0) / 255)
  }
  return values
}
describe('achromatic structure and clipped flash protection', () => {
  for (const name of truthCases) it(name, () => {
    const truth = motionTruth(name), measured = measureSceneCut(sample(truth, truth.a), sample(truth, truth.b))
    expect(measured.cut).toBe(truth.cut)
    expect(measured.structure.chromaticDelta).toBeGreaterThanOrEqual(0)
    if (name === 'gray-cut') expect(measured.structure.maximumLuminanceCorrelation).toBeLessThan(.35)
    if (name === 'gray-pan') expect(measured.structure.maximumLuminanceCorrelation).toBeGreaterThan(.8)
    if (name === 'clipped-flash') expect(measured.structure.flatAchromaticEndpoint).toBe(true)
  })
  it('preserves existing chromatic cuts even with matching luminance structure', () => {
    const cut = reference.fixtures.find(f => f.name === 'chromatic-cut')
    if (!cut) throw new Error('Missing chromatic reference')
    expect(measureSceneCut(cut.a, cut.b).cut).toBe(true)
  })
  it('leaves uniform grayscale cuts ambiguous and rejects malformed structural metrics', () => {
    expect(measureSceneCut(Array(576 * 3).fill(.2) as number[], Array(576 * 3).fill(.8) as number[]).cut).toBe(false)
    expect(() => classifySceneCut(.2, 1, 1, { maximumLuminanceCorrelation: NaN, chromaticDelta: 0, flatAchromaticEndpoint: false })).toThrow('metric')
  })
  it('keeps solid chromatic hard cuts eligible', () => {
    const first = Array.from({ length: 576 }, () => [.8, .1, .1]).flat()
    const second = Array.from({ length: 576 }, () => [.1, .1, .8]).flat()
    expect(measureSceneCut(first, second).cut).toBe(true)
  })
  it('keeps the normalized scenes consistent at full native and odd dimensions', () => {
    for (const [width, height] of [[641, 359], [1280, 720]] as const) for (const name of ['gray-cut', 'gray-pan', 'clipped-flash']) {
      const truth = motionTruth(name, width, height)
      expect(measureSceneCut(sample(truth, truth.a), sample(truth, truth.b)).cut).toBe(truth.cut)
    }
  })
})
