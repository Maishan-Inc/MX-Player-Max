import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { reserveVideoDirectory, requireSustainedMedia, buildIdentity, parseVideoProbe } from '../ai-video-support.mjs'
import { createTestWorkspace } from './test-workspace.mjs'

test('failed report directories cannot be reused or escape the project', async t => {
  const root = await createTestWorkspace(t)
  const directory = resolve(root, 'report')
  await reserveVideoDirectory(root, directory)
  await assert.rejects(reserveVideoDirectory(root, directory), { code: 'EEXIST' })
  await assert.rejects(reserveVideoDirectory(root, resolve(root, '../outside-video-report')), /inside/)
})
test('sustained rate uses actual media duration and never substitutes a loop', () => {
  assert.throws(() => requireSustainedMedia(1860, 1800, 1.25, false, false), /short/)
  assert.throws(() => requireSustainedMedia(2300, 1800, 1.25, false, true), /loop/)
  requireSustainedMedia(2300, 1800, 1.25, false, false)
})
test('served build identity detects asset edits independently from sources', async t => {
  const directory = await createTestWorkspace(t)
  await writeFile(resolve(directory, 'asset.js'), 'old')
  const before = await buildIdentity(directory)
  await writeFile(resolve(directory, 'asset.js'), 'new')
  const after = await buildIdentity(directory)
  assert.notEqual(before.sha256, after.sha256); assert.equal(after.files.length, 1)
})
test('movie output size comes from the actual video stream, including non-motion filenames', () => {
  const metadata = parseVideoProbe('Duration: 00:00:52.21, start: 0.000000\n  Stream #0:0: Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 854x480 [SAR 1:1 DAR 427:240], 24 fps\n  Stream #0:1: Audio: aac, 48000 Hz, stereo')
  assert.deepEqual(metadata, { durationSeconds: 52.21, width: 854, height: 480 })
  assert.throws(() => parseVideoProbe('Duration: 00:00:30.00\n Stream #0:0: Audio: aac, 48000 Hz'), /dimensions/)
  assert.throws(() => parseVideoProbe('Stream #0:0: Video: h264, yuv420p, 9000x480, 30 fps'), /out of range/)
})
test('MP4 stream IDs and codec tags cannot replace actual frame dimensions', () => {
  const metadata = parseVideoProbe('Duration: 00:00:52.21, start: 0.000000\n  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(progressive), 854x480, 537 kb/s, 24 fps\n  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz, stereo')
  assert.deepEqual(metadata, { durationSeconds: 52.21, width: 854, height: 480 })
})
test('a codec description that contains a size is not video stream metadata', () => {
  assert.throws(() => parseVideoProbe('Stream #0:0: Video: opaque (640x480), yuv420p, 24 fps'), /dimensions/)
})
