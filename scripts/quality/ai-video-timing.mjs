/** Playback counters and their timestamps must be read at the same page boundary. */
export function snapshotElapsedMs(initial, snapshot) {
  if (!Number.isFinite(initial?.elapsedMs) || initial.elapsedMs < 0 || !Number.isFinite(snapshot?.elapsedMs) || snapshot.elapsedMs < initial.elapsedMs) {
    throw new Error('Invalid or reset page observation clock')
  }
  return snapshot.elapsedMs - initial.elapsedMs
}
export function observedSubmissionTiming(initial, final) {
  const wallSeconds = snapshotElapsedMs(initial, final) / 1000
  if (!(wallSeconds > 0)) throw new Error('Invalid zero observation duration')
  const frames = final.presentedFrames - initial.presentedFrames
  if (!Number.isSafeInteger(frames) || frames < 0) throw new Error('Invalid observed submission counters')
  const draws = final.drawCompletions && initial.drawCompletions ? final.drawCompletions.completedDraws - initial.drawCompletions.completedDraws : null
  if (draws !== null && (!Number.isSafeInteger(draws) || draws < 0)) throw new Error('Invalid observed GPU completion counters')
  return { wallSeconds, fps: frames / wallSeconds, completedDrawFps: draws === null ? null : draws / wallSeconds }
}
