import { mkdir, open } from 'node:fs/promises'
import { dirname } from 'node:path'
import { assertWorkspaceDataPath } from './windows-chrome-paths.mjs'

export function parseProfileOptions(root, args = []) {
  const values = new Map()
  const allowed = new Set(['output', 'samples', 'rate', 'frames', 'isolated', 'instrumented', 'cache', 'submission'])
  for (const arg of args) {
    const match = /^--([a-z]+)=(.+)$/.exec(arg)
    if (!match || !allowed.has(match[1]) || values.has(match[1])) throw new Error(`Invalid profile option: ${arg}`)
    values.set(match[1], match[2])
  }
  const samples = Number(values.get('samples') ?? 120)
  const rate = Number(values.get('rate') ?? 1)
  if (!Number.isSafeInteger(samples) || samples < 100 || samples > 10000) throw new Error('Steady profile requires 100–10000 samples per path')
  if (![1, 1.25].includes(rate)) throw new Error('Profile playback rate must be 1 or 1.25')
  for (const name of ['isolated', 'instrumented', 'cache', 'submission']) if (values.has(name) && !['true', 'false'].includes(values.get(name))) throw new Error(`Invalid ${name}`)
  const stamp = new Date().toISOString().replaceAll(':', '-')
  return {
    output: assertWorkspaceDataPath(root, values.get('output') ?? `docs/development/evidence/rife-vp9-av1-2026-11-15/nodes-${stamp}.json`),
    frames: assertWorkspaceDataPath(root, values.get('frames') ?? 'tests/media/generated/ai/profile-motion-720p-round2'),
    samples, rate, isolated: values.get('isolated') === 'true', instrumented: values.get('instrumented') !== 'false', cacheSourceFeatures: values.get('cache') !== 'false',
    reuseSubmissionResources: values.get('submission') !== 'false',
  }
}

/** Reserve before launching Chrome; never truncate an old report, even after failure. */
export async function reserveProfileOutput(root, output) {
  assertWorkspaceDataPath(root, output)
  await mkdir(dirname(output), { recursive: true })
  const handle = await open(output, 'wx')
  let finished = false
  return {
    async finish(report) {
      if (finished) throw new Error('Profile reservation already finalized')
      finished = true
      try { await handle.writeFile(JSON.stringify(report, null, 2) + '\n') } finally { await handle.close() }
    },
  }
}

/** 30FPS input → 60FPS wall cadence. Integer eighth-frame positions avoid endpoint rounding. */
export function cadenceSlots(count, rate, origin = 0) {
  if (!Number.isSafeInteger(count) || count < 1 || ![1, 1.25].includes(rate) || !Number.isSafeInteger(origin) || origin < 0) throw new Error('Invalid cadence')
  return Array.from({ length: count }, (_, index) => {
    const eighths = index * (rate === 1 ? 4 : 5)
    return { index, sourceIndex: Math.floor(eighths / 8), phase: (eighths % 8) / 8, timestamp: origin + Math.round(index * rate * 1_000_000 / 60) }
  })
}

export function summarize(values) {
  if (!values.length || values.some(value => !Number.isFinite(value) || value < 0)) throw new Error('Invalid timing samples')
  const sorted = [...values].sort((a, b) => a - b)
  return { samples: values.length, p50: sorted[Math.ceil(sorted.length * .5) - 1], p95: sorted[Math.ceil(sorted.length * .95) - 1], mean: values.reduce((a, b) => a + b, 0) / values.length, min: sorted[0], max: sorted.at(-1) }
}
