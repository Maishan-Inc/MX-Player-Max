/** Browser profiling with actual decoded PNGs at native model resolution. */
export async function profileAiPage(config) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter || adapter.info.isFallbackAdapter) throw new Error('A physical WebGPU adapter is required')
  const timestampSupported = adapter.features.has('timestamp-query')
  let timestampEnabled = false, timestampFailure = null, device
  if (config.instrumented && timestampSupported) {
    try { device = await adapter.requestDevice({ requiredFeatures: ['timestamp-query'] }); timestampEnabled = device.features.has('timestamp-query') }
    catch (error) { timestampFailure = String(error) }
  }
  device ??= await adapter.requestDevice()
  const errors = []
  device.addEventListener('uncapturederror', event => errors.push(event.error.message))
  const { parseMxai } = await import('/postprocess/assets/mxai')
  const { createRifeGraph, uploadTensorStore, nodeGraphInputs } = await import('/postprocess/gpu/graph')
  const { RifeGraphExecutor } = await import('/postprocess/gpu/rife')
  const { WebGpuSuperResolutionStage } = await import('/postprocess/gpu/stages')
  const { VideoFrameUploads } = await import('/postprocess/gpu/uploads')
  const { GpuSceneCutDetector } = await import('/postprocess/gpu/scene-cut')
  const summary = values => {
    const sorted = [...values].sort((a, b) => a - b)
    return { samples: values.length, p50: sorted[Math.ceil(values.length * .5) - 1], p95: sorted[Math.ceil(values.length * .95) - 1], mean: values.reduce((a, b) => a + b, 0) / values.length, min: sorted[0], max: sorted.at(-1) }
  }
  const load = async name => {
    const started = performance.now(), response = await fetch('/weights/' + name)
    if (!response.ok) throw new Error(`Model HTTP ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer()), downloaded = performance.now(), model = parseMxai(bytes)
    return { model, downloadMs: downloaded - started, parseMs: performance.now() - downloaded, bytes: bytes.byteLength }
  }
  const rifeLoad = await load('rife/rife_v4.25.mxai'), srLoad = await load('rt4ksr/rt4ksr_x2.mxai')
  const inputs = []
  let executor, store, uploads, detector, sr
  try {
    for (let index = 0; index < config.frames.length; index++) {
      const response = await fetch('/frames/' + config.frames[index])
      if (!response.ok) throw new Error('Motion frame load failed')
      const bitmap = await createImageBitmap(await response.blob())
      const frame = new VideoFrame(bitmap, { timestamp: Math.round(index * 1_000_000 / 30) }); bitmap.close()
      if (frame.displayWidth !== 1280 || frame.displayHeight !== 720) { frame.close(); throw new Error('Profile requires actual 1280×720 inputs') }
      inputs.push({ location: 'cpu', frame, timestamp: frame.timestamp })
    }
    const initStart = performance.now(), graph = createRifeGraph(rifeLoad.model)
    store = uploadTensorStore(device, rifeLoad.model, new Set(graph.tensorNames), graph.derivedTensors)
    let latestNodes = [], latestExecution = null, latestDetection = null
    executor = RifeGraphExecutor.create({ device, model: rifeLoad.model, tensorStore: store, graph, cacheSourceFeatures: config.cacheSourceFeatures !== false,
      reuseSubmissionResources: config.reuseSubmissionResources !== false,
      ...(config.instrumented ? { onProfile: nodes => { latestNodes = nodes }, onExecutionProfile: value => { latestExecution = value } } : {}) })
    sr = new WebGpuSuperResolutionStage({ device, model: srLoad.model })
    uploads = new VideoFrameUploads(device)
    detector = new GpuSceneCutDetector(device, device.queue, config.instrumented ? value => { latestDetection = value } : undefined)
    const initializationMs = performance.now() - initStart
    const phases = config.rate === 1 ? [.5] : [.625, .25, .875, .5, .125, .75, .375]
    const paths = []
    for (const name of ['rife-synthesis', 'sr-endpoint', 'both-synthesis', 'rife-endpoint', 'rife-cadence', 'both-cadence']) {
      const warmups = [], steady = []
      let first = null
      for (let index = 0; index < config.samples + 4; index++) {
        const cadence = name.endsWith('cadence'), slot = config.slots[(index + config.slots.length - 4) % config.slots.length]
        const pairIndex = (cadence ? slot.sourceIndex : index * 3) % (inputs.length - 1), a = inputs[pairIndex], b = inputs[pairIndex + 1]
        const phase = cadence ? slot.phase : name.endsWith('endpoint') ? 0 : phases[index % phases.length]
        const synthesize = phase > 0 && (name.includes('synthesis') || cadence)
        latestNodes = []; latestExecution = null; latestDetection = null
        const start = performance.now()
        let uploadCallMs = 0, uploadFenceMs = 0, detectionMs = 0, synthesisMs = 0, srMs = 0, mid, out, metrics = null
        try {
          if (synthesize) {
            const uploading = performance.now(), ta = uploads.get(a, 0), tb = uploads.get(b, 0)
            uploadCallMs = performance.now() - uploading
            const waiting = performance.now(); await device.queue.onSubmittedWorkDone(); uploadFenceMs = performance.now() - waiting
            const detecting = performance.now(); metrics = await detector.detect(ta, tb, 0); detectionMs = performance.now() - detecting
            // Full model even when the detector flags a cut; flags remain visible.
            const inferring = performance.now()
            mid = (await executor.process({ source0: ta.texture, source1: tb.texture, width: 1280, height: 720, timestep: phase, timestamp: a.timestamp + Math.round(phase * (b.timestamp - a.timestamp)),
              ...(config.cacheSourceFeatures !== false ? { sourceFrames: [a.frame, b.frame], epoch: 0 } : {}) })).frame
            synthesisMs = performance.now() - inferring
          }
          if (name === 'sr-endpoint' || name.startsWith('both')) {
            const startedSr = performance.now(); out = await sr.process(mid ?? a, 0); srMs = performance.now() - startedSr
          }
          const result = { wallMs: performance.now() - start, uploadCallMs, uploadFenceMs, detectionMs, synthesisMs, srMs, phase, synthesized: synthesize,
            inputPair: [config.frames[pairIndex], config.frames[pairIndex + 1]], outputSize: name.startsWith('rife') ? [1280, 720] : [2560, 1440],
            detector: metrics, detectionTiming: latestDetection, execution: latestExecution, nodes: latestNodes }
          if (index === 0) first = result
          else if (index < 4) warmups.push(result)
          else steady.push(result)
        } finally { if (out?.location === 'gpu') out.release(); if (mid?.location === 'gpu') mid.release() }
      }
      const timings = Object.fromEntries(['wallMs', 'uploadCallMs', 'uploadFenceMs', 'detectionMs', 'synthesisMs', 'srMs'].map(field => [field, summary(steady.map(sample => sample[field]))]))
      const executions = steady.map(value => value.execution).filter(Boolean)
      for (const field of ['cpuRecordMs', 'bindGroupMs', 'parameterWriteMs', 'submitMs', 'fenceWaitMs', 'queryMapWaitMs', 'gpuPassSumMs', 'gpuSpanMs']) {
        timings[field] = executions.length && executions.every(value => value[field] !== null) ? summary(executions.map(value => value[field])) : null
      }
      const nodeSamples = steady.filter(value => value.nodes.length > 0)
      const nodeKinds = [...new Set(nodeSamples.flatMap(sample => sample.nodes.map(node => node.kind)))]
      const hotspots = nodeKinds.map(kind => { const values = nodeSamples.flatMap(sample => sample.nodes.filter(node => node.kind === kind).map(node => node.microseconds));
        return { kind, executedSamples: values.length, omittedSamples: nodeSamples.length - values.length, microseconds: summary(values) } }).sort((a, b) => b.microseconds.mean - a.microseconds.mean)
      const graphCoverage = executions.length ? { graphNodes: graph.nodes.length, recordedPasses: executions.map(value => value.passes), cachedNodes: executions.map(value => value.cachedNodes),
        complete: executions.every(value => value.passes + value.cachedNodes === value.graphNodes) } : null
      paths.push({ name, firstExecution: first, warmups, steady: timings, hotspots, raw: steady, graphCoverage,
        measuredCadence: name.endsWith('cadence') ? { synthesisCalls: steady.filter(sample => sample.synthesized).length, endpointCalls: steady.filter(sample => !sample.synthesized).length, distinctPairs: new Set(steady.map(sample => sample.inputPair.join('/'))).size,
          note: 'Actual requested sequence with pair/phase reuse over48 decoded fixtures; not SDK wallFPS or a global PTS uniqueness claim.' } : null })
    }
    const padded = executor.paddedSize(1280, 720)
    const tensorShapes = graph.nodes.map(node => ({ id: node.id, kind: node.kind, inputs: nodeGraphInputs(node), width: node.kind === 'blend' ? 1280 : padded.width / node.divisor,
      height: node.kind === 'blend' ? 720 : padded.height / node.divisor, channels: node.kind === 'blend' ? 4 : node.channels }))
    const report = { adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description, device: adapter.info.device, isFallbackAdapter: adapter.info.isFallbackAdapter },
      isolated: crossOriginIsolated, timing: { timestampSupported, timestampEnabled, timestampFailure, gpu: timestampEnabled ? 'WebGPU timestamp-query for actually recorded compute passes; cached nodes have no GPU timestamp' : 'unavailable; GPU fields null', wall: 'performance.now and onSubmittedWorkDone/mapAsync; includes scheduling', instrumented: config.instrumented, cacheSourceFeatures: config.cacheSourceFeatures !== false, reuseSubmissionResources: config.reuseSubmissionResources !== false },
      modelLoading: { rife: { ...rifeLoad, model: undefined }, sr: { ...srLoad, model: undefined } }, initializationMs, paths, tensorShapes,
      cadence: { sourceFps: 30, outputWallFps: 60, rate: config.rate, slots: config.slots, synthesisCalls: config.slots.filter(slot => slot.phase !== 0).length, endpointCalls: config.slots.filter(slot => slot.phase === 0).length,
        idealSynthesisFraction: config.rate === 1 ? .5 : .875, note: 'Exact cadence demand, not measured playback throughput. Both mode invokes full SR at every output slot.' },
      resources: { rife: executor.resourceStats, sr: sr.resourceStats, uploadsBytes: uploads.resourceBytes, detectorBytes: detector.resourceBytes, originalTensorStoreBytes: [...store.tensors.values()].reduce((sum, value) => sum + value.buffer.size, 0) }, errors }
    const beforeClose = executor.submissionStats
    executor.close()
    const afterClose = executor.submissionStats
    report.submissionResources = { beforeClose, afterClose, closed: afterClose.parameterStagingBytes === 0 && afterClose.bindGroupCacheEntries === 0 }
    return report
  } finally { detector?.close(); uploads?.close(); executor?.close(); sr?.close(); store?.close(); for (const input of inputs) input.frame.close(); device.destroy() }
}
