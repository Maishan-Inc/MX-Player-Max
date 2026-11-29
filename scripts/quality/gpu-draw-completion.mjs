/** Test-only observation of actual SDK render commands and their queue fences. */
export function installGpuDrawCompletionObserver() {
  const state = {
    available: Boolean(globalThis.GPUCommandEncoder && globalThis.GPURenderPassEncoder && globalThis.GPUQueue),
    submittedDraws: 0, completedDraws: 0, rejectedDraws: 0,
    drawCalls: 0, inFlightDraws: 0, maximumInFlightDraws: 0, recent: [], errors: [],
    method: 'A submission containing nonempty render-pass draw commands is completed by GPUQueue.onSubmittedWorkDone; compute-only work and empty passes are excluded. This is GPU queue completion, not physical scanout.',
  }
  globalThis.__aiDrawCompletion = () => JSON.parse(JSON.stringify(state))
  if (!state.available) return
  const encoders = new WeakMap(), passes = new WeakMap(), buffers = new WeakMap()
  const begin = GPUCommandEncoder.prototype.beginRenderPass
  GPUCommandEncoder.prototype.beginRenderPass = function (...args) {
    const pass = begin.apply(this, args)
    let record = encoders.get(this)
    if (!record) { record = { draws: 0 }; encoders.set(this, record) }
    passes.set(pass, record)
    return pass
  }
  for (const method of ['draw', 'drawIndexed']) {
    const original = GPURenderPassEncoder.prototype[method]
    if (!original) continue
    GPURenderPassEncoder.prototype[method] = function (...args) {
      const result = original.apply(this, args)
      if (args[0] > 0 && (args[1] ?? 1) > 0) {
        const record = passes.get(this)
        if (record) record.draws++
      }
      return result
    }
  }
  const finish = GPUCommandEncoder.prototype.finish
  GPUCommandEncoder.prototype.finish = function (...args) {
    const buffer = finish.apply(this, args)
    const record = encoders.get(this)
    if (record?.draws) buffers.set(buffer, record.draws)
    return buffer
  }
  const submit = GPUQueue.prototype.submit, done = GPUQueue.prototype.onSubmittedWorkDone
  GPUQueue.prototype.submit = function (commands) {
    const submitted = Array.from(commands)
    const result = submit.call(this, submitted)
    const draws = submitted.reduce((total, buffer) => total + (buffers.get(buffer) ?? 0), 0)
    if (!draws) return result
    const id = ++state.submittedDraws, submittedAt = performance.now()
    state.drawCalls += draws
    state.inFlightDraws++
    state.maximumInFlightDraws = Math.max(state.maximumInFlightDraws, state.inFlightDraws)
    const settle = (error) => {
      state.inFlightDraws--
      if (error === undefined) state.completedDraws++
      else { state.rejectedDraws++; if (state.errors.length < 32) state.errors.push(String(error)) }
      const completedAt = performance.now()
      state.recent.push({ id, submittedAt, completedAt, wallMs: completedAt - submittedAt, draws, passed: error === undefined })
      if (state.recent.length > 240) state.recent.shift()
    }
    try { void done.call(this).then(() => settle(), error => settle(error)) }
    catch (error) { settle(error) }
    return result
  }
}
