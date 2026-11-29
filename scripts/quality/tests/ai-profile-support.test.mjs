import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { parseProfileOptions, reserveProfileOutput, cadenceSlots, summarize } from '../ai-profile-support.mjs'
import { createTestWorkspace } from './test-workspace.mjs'

const root = fileURLToPath(new URL('../../..', import.meta.url))

test('profile refuses undersampling, unsupported rates and paths outside the workspace', () => {
  for (const args of [['--samples=99'], ['--rate=2'], ['--output=../escape.json'], ['--unknown=1']]) {
    assert.throws(() => parseProfileOptions(root, args))
  }
  const options = parseProfileOptions(root, ['--samples=100', '--rate=1.25', '--output=.release-tmp/new-profile.json'])
  assert.equal(options.samples, 100)
  assert.equal(options.rate, 1.25)
  assert.equal(options.output, resolve(root, '.release-tmp/new-profile.json'))
})

test('profile distinguishes actual immutable-source reuse from the full reference path', () => {
  assert.equal(parseProfileOptions(root, []).cacheSourceFeatures, true)
  assert.equal(parseProfileOptions(root, ['--cache=false']).cacheSourceFeatures, false)
  assert.throws(() => parseProfileOptions(root, ['--cache=maybe']))
})

test('profile independently selects submission reuse without changing source caching or sampling', () => {
  assert.equal(parseProfileOptions(root, []).reuseSubmissionResources, true)
  const reference = parseProfileOptions(root, ['--submission=false', '--samples=240', '--cache=true'])
  assert.equal(reference.reuseSubmissionResources, false)
  assert.equal(reference.cacheSourceFeatures, true)
  assert.equal(reference.samples, 240)
  assert.throws(() => parseProfileOptions(root, ['--submission=maybe']))
  assert.throws(() => parseProfileOptions(root, ['--submission=true', '--submission=false']))
})

test('cadence uses integer source/output ratios and preserves timestamps beyond 32 bits', () => {
  const normal = cadenceSlots(8, 1)
  assert.deepEqual(normal.map(slot => slot.phase), [0, .5, 0, .5, 0, .5, 0, .5])
  const faster = cadenceSlots(8, 1.25, 2_300_000_000)
  assert.deepEqual(faster.map(slot => slot.phase), [0, .625, .25, .875, .5, .125, .75, .375])
  assert.equal(faster.filter(slot => slot.phase !== 0).length, 7)
  assert.ok(faster.at(-1).timestamp > 2_300_000_000)
})

test('profile reservation rejects an existing result without altering its bytes', async t => {
  const workspace = await createTestWorkspace(t)
  const output = resolve(workspace, 'report.json')
  const reservation = await reserveProfileOutput(workspace, output)
  await reservation.finish({ preserved: true })
  const before = await readFile(output)
  await assert.rejects(reserveProfileOutput(workspace, output), { code: 'EEXIST' })
  assert.deepEqual(await readFile(output), before)
})

test('summaries use nearest-rank p95 and keep zero-duration observations', () => {
  const summary = summarize(Array.from({ length: 100 }, (_, index) => index))
  assert.equal(summary.samples, 100)
  assert.equal(summary.p50, 49)
  assert.equal(summary.p95, 94)
  assert.equal(summary.mean, 49.5)
  assert.throws(() => summarize([1, NaN]))
})
