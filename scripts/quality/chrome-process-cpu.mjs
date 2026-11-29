/** Sum observed Chrome process CPU counter increments, including newly spawned processes. */
export class ChromeProcessCpuAccumulator {
  #previous = new Map()
  #initialized = false
  #seconds = 0
  #samples = 0

  observe(processInfo) {
    if (!Array.isArray(processInfo)) throw new Error('Chrome processInfo must be an array')
    for (const process of processInfo) {
      if (!Number.isInteger(process.id) || process.id < 0 || !Number.isFinite(process.cpuTime) || process.cpuTime < 0) throw new Error('Invalid Chrome process CPU counter')
    }
    for (const process of processInfo) {
      const previous = this.#previous.get(process.id)
      if (this.#initialized) this.#seconds += previous === undefined || process.cpuTime < previous ? process.cpuTime : process.cpuTime - previous
      this.#previous.set(process.id, process.cpuTime)
    }
    this.#initialized = true
    this.#samples += 1
  }

  get milliseconds() { return this.#seconds * 1000 }
  get samples() { return this.#samples }
}

export async function observeChromeProcessCpu(browser) {
  const accumulator = new ChromeProcessCpuAccumulator()
  let session
  let reason = null
  let pending = Promise.resolve()
  let busy = false
  const sample = async () => {
    if (busy || reason !== null) return
    busy = true
    try {
      const report = await session.send('SystemInfo.getProcessInfo')
      accumulator.observe(report.processInfo)
    } catch { reason = 'Chrome SystemInfo.getProcessInfo CPU counters are unavailable' }
    finally { busy = false }
  }
  try { session = await browser.newBrowserCDPSession(); await sample() }
  catch { reason = 'Browser-level Chrome CDP session is unavailable' }
  const timer = reason === null ? setInterval(() => { if (!busy) pending = sample() }, 1000) : null
  return {
    async stop() {
      if (timer !== null) clearInterval(timer)
      await pending
      if (session) { await sample(); await session.detach().catch(() => undefined) }
      return {
        metric: reason === null && accumulator.samples >= 2 ? { value: accumulator.milliseconds, reason: null } : { value: null, reason: reason ?? 'Insufficient Chrome CPU counter samples' },
        samples: accumulator.samples,
        method: 'Chrome CDP SystemInfo.getProcessInfo process CPU counter increments sampled once per second; terminated processes are retained at their last observed counter',
      }
    },
  }
}
