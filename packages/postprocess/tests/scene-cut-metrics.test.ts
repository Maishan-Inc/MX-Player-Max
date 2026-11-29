import { describe, expect, it } from 'vitest'
import reference from './fixtures/scene-cut-reference.json'
import { classifySceneCut, measureSceneCut } from '../src/scene-cut'

describe('conservative chromatic scene detection', () => {
  for (const fixture of reference.fixtures) {
    it(fixture.name, () => {
      const measured = measureSceneCut(fixture.a, fixture.b)
      // Boundary observations explicitly document ambiguity; they are not accuracy claims.
      const expected = fixture.expected ?? false
      expect(measured.cut).toBe(expected)
    })
  }
  it('rejects truncated or invalid normalized input', () => {
    expect(() => measureSceneCut([], [])).toThrow('32x18')
    const first = reference.fixtures[0]
    if (!first) throw new Error('Missing reference')
    expect(() => measureSceneCut([Infinity, ...first.a.slice(1)], first.b)).toThrow('normalized')
    expect(() => classifySceneCut(NaN, 1, 1)).toThrow('metric')
    expect(() => classifySceneCut(.2, 2, 1)).toThrow('metric')
  })
})
