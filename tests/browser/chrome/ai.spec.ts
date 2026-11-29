import { test, expect, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import type { AiAcceptanceSnapshot } from '../../../apps/demo/src/ai-acceptance'

declare global { interface Window { __aiDevices?: GPUDevice[]; __aiValidationErrors?: string[]; __readbackDevice?: GPUDevice; __aiRejectNextCompletion?: boolean } }

async function snapshot(page: Page): Promise<AiAcceptanceSnapshot> {
  return page.evaluate(() => { if (!window.__aiSnapshot) throw new Error('AI snapshot missing'); return window.__aiSnapshot() })
}
async function start(page: Page, extra: Record<string,string> = {}): Promise<void> {
  const params = new URLSearchParams({ aiAcceptance:'video', mode:'both', sample:'/ai-media/motion-640x360-30.webm', degrade:'false', target:'60', ui:'true', surface:'output', ...extra })
  await page.goto(`/?${params}`)
  await page.locator('#ai-start').click({noWaitAfter:true})
  await page.waitForFunction(() => document.body.dataset.status === 'running', undefined, {timeout:60_000})
  const cdp = await page.context().browser()?.newBrowserCDPSession()
  if (cdp) {
    const ids = (await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id).filter(Number.isSafeInteger)
    await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',`& '${resolve('scripts/quality/configure-chrome-processes.ps1').replaceAll("'","''")}' -ProcessIds @(${ids.join(',')})`],{windowsHide:true,env:process.env})
    await cdp.detach()
  }
  await page.waitForFunction(() => (window.__aiSnapshot?.().presentedFrames ?? 0) > 15)
}
async function progresses(page: Page): Promise<void> {
  const before = (await snapshot(page)).presentedFrames
  await page.waitForFunction(count => (window.__aiSnapshot?.().presentedFrames ?? 0) > count + 10, before, {timeout:15_000})
}

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => {
    window.__aiValidationErrors = []
    const original = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (descriptor?: GPUDeviceDescriptor): Promise<GPUDevice> {
      const device = await original.call(this, descriptor)
      device.addEventListener('uncapturederror', event => { if ((window.__aiValidationErrors?.length ?? 0) < 32) window.__aiValidationErrors?.push(event.error.message) })
      return device
    }
  })
})

test.afterEach(async ({page},info) => {
  const value = await page.evaluate(() => window.__aiSnapshot?.()).catch(() => undefined)
  if (value) await info.attach('ai-diagnostics',{body:JSON.stringify(value,null,2),contentType:'application/json'})
  const gpuErrors = await page.evaluate(() => window.__aiValidationErrors ?? [])
  expect(gpuErrors).toEqual([])
  await page.evaluate(() => { window.__aiUi?.destroy(); window.__aiPlayer?.destroy() }).catch(() => {})
})

for (const isolated of ['false','true']) {
  test(`odd 24FPS input keeps full dimensions through Seek and EOS (${isolated})`, async ({page}) => {
    await start(page, { isolated, sample: '/ai-media/motion-641x359-24.webm', mode: 'both', ui: 'false', target: '60', budget: '0.6' })
    await progresses(page)
    const initial = await snapshot(page)
    expect(initial.media?.tracks.find(track => track.kind === 'video')?.frameRate).toBeCloseTo(24, 2)
    expect(initial.ai?.interpolatedFrames).toBeGreaterThan(0)
    expect(initial.ai?.outputWidth).toBe(1282)
    expect(initial.ai?.outputHeight).toBe(718)
    expect(initial.canvasSize).toEqual([1282,718])
    expect(initial.aiStatus.superResolution.enabled).toBe(true)
    expect(initial.aiStatus.interpolation.enabled).toBe(true)
    await page.evaluate(async () => { const player = window.__aiPlayer; if (!player?.media?.duration) throw new Error('Fixture duration missing'); await player.seek(player.media.duration - 1_500_000); await player.play() })
    await page.waitForFunction(() => window.__aiSnapshot?.().state === 'ended', undefined, { timeout: 15_000 })
    const ended = await snapshot(page)
    expect(ended.clock?.epoch).toBeGreaterThan(initial.clock?.epoch ?? -1)
    expect(ended.video?.endOfStream).toBe(true)
    expect(ended.audio?.endOfStream).toBe(true)
    expect(ended.audio?.renderedFrames).toBeGreaterThan(0)
    expect(ended.audio?.underruns).toBe(0)
    expect(ended.audio?.overflows).toBe(0)
    expect(ended.renderer?.invalidFrames).toBe(0)
    expect(ended.renderer?.fallbackCount).toBe(0)
    expect(ended.errors).toEqual([])
  })

  test(`real H264 AAC movie keeps full AI and drains EOS after Seek (${isolated})`, async ({page}) => {
    await start(page, { isolated, sample: '/ai-media/sintel-trailer.mp4', mode: 'both', ui: 'false', target: 'auto', budget: '0.6', 'input-width': '854', 'input-height': '480' })
    await progresses(page)
    const initial = await snapshot(page), video = initial.media?.tracks.find(track => track.kind === 'video')
    expect(video?.codec).toMatch(/^avc1/)
    expect(initial.media?.tracks.find(track => track.kind === 'audio')?.codec).toMatch(/^mp4a/)
    expect(initial.firstPcmMs).toBeGreaterThan(0)
    expect(initial.ai?.interpolatedFrames).toBeGreaterThan(0)
    expect(initial.ai?.outputWidth).toBe((video?.width ?? 0) * 2)
    expect(initial.ai?.outputHeight).toBe((video?.height ?? 0) * 2)
    expect(initial.canvasSize).toEqual([1708, 960])
    expect(initial.aiStatus.superResolution.enabled).toBe(true)
    expect(initial.aiStatus.interpolation.enabled).toBe(true)
    await page.evaluate(async () => { const player = window.__aiPlayer; if (!player?.media?.duration) throw new Error('Movie duration missing'); await player.seek(player.media.duration - 1_500_000); await player.play() })
    await page.waitForFunction(() => {
      const value = window.__aiSnapshot?.()
      if (value?.state !== 'playing' || !value.audio?.endOfStream || value.audio.bufferedFrames !== 0) return false
      window.__aiPlayer?.pause()
      return true
    }, undefined, { timeout: 15_000 })
    const paused = await snapshot(page)
    await page.waitForTimeout(100)
    expect((await snapshot(page)).clock?.mediaTime).toBe(paused.clock?.mediaTime)
    await page.evaluate(async () => { window.__aiPlayer?.setPlaybackRate(1.25); await window.__aiPlayer?.play() })
    await page.waitForFunction(() => window.__aiSnapshot?.().state === 'ended', undefined, { timeout: 15_000 })
    const ended = await snapshot(page)
    expect(ended.clock?.epoch).toBeGreaterThan(initial.clock?.epoch ?? -1)
    expect(ended.audio?.outputState).toBe('drained')
    expect(ended.video?.endOfStream).toBe(true)
    expect(ended.audio?.endOfStream).toBe(true)
    expect(ended.audio?.renderedFrames).toBeGreaterThan(0)
    expect(ended.audio?.renderedFrames).toBe(paused.audio?.renderedFrames)
    expect(ended.audio?.underruns).toBe(0)
    expect(ended.audio?.overflows).toBe(0)
    expect(ended.renderer?.invalidFrames).toBe(0)
    expect(ended.renderer?.fallbackCount).toBe(0)
    expect(ended.errors).toEqual([])
  })

  test(`scene protection survives Seek and reports holds separately (${isolated})`, async ({page}) => {
    await start(page, { mode: 'rife', isolated, scene: 'conservative', ui: 'false', budget: '0.8' })
    expect((await snapshot(page)).ai?.sceneCut?.mode).toBe('conservative')
    const before = (await snapshot(page)).ai?.sceneCut?.detectedPairs ?? 0
    await page.evaluate(async () => { await window.__aiPlayer?.seek(4_800_000); await window.__aiPlayer?.play() })
    await page.waitForFunction(count => (window.__aiSnapshot?.().ai?.sceneCut?.detectedPairs ?? 0) > count, before, { timeout: 15_000 })
    const value = await snapshot(page)
    expect(value.ai?.sceneCut?.heldSynthesisRequests).toBeGreaterThan(0)
    expect(value.ai?.interpolatedFrames).toBeGreaterThan(0)
    expect(value.errors).toEqual([])
    await progresses(page)
  })

  test(`SDK can disable scene protection and retain full RIFE (${isolated})`, async ({page}) => {
    await start(page, { mode: 'rife', isolated, scene: 'off', ui: 'false', budget: '0.8' })
    await progresses(page)
    const value = await snapshot(page)
    expect(value.ai?.sceneCut).toBeUndefined()
    expect(value.ai?.interpolatedFrames).toBeGreaterThan(0)
    expect(value.aiStatus.interpolation.enabled).toBe(true)
    expect(value.errors).toEqual([])
  })

  test(`real UI toggles, concurrent requests, Seek and rate (${isolated})`, async ({page}) => {
    let srDownloads=0, rifeDownloads=0
    page.on('request',request => { if(request.url().includes('rt4ksr_x2.mxai'))srDownloads++; if(request.url().includes('rife_v4.25.mxai'))rifeDownloads++ })
    await start(page,{isolated})
    await page.locator('[data-mxp-action="settings"]').click()
    await expect(page.getByRole('checkbox',{name:'超分辨率',exact:true})).toBeChecked()
    await expect(page.getByRole('checkbox',{name:'插帧',exact:true})).toBeChecked()
    await page.getByRole('checkbox',{name:'插帧',exact:true}).uncheck()
    await expect.poll(async () => (await snapshot(page)).aiStatus.interpolation.enabled).toBe(false)
    await progresses(page)
    await page.getByRole('checkbox',{name:'超分辨率',exact:true}).uncheck()
    await expect.poll(async () => (await snapshot(page)).aiStatus.superResolution.enabled).toBe(false)
    await progresses(page)
    await page.evaluate(async () => {
      const player=window.__aiPlayer; if(!player)throw new Error('missing player')
      await Promise.all([player.setAiPostProcess({interpolation:true}),player.setAiPostProcess({superResolution:true})])
    })
    await progresses(page)
    expect(srDownloads).toBe(1); expect(rifeDownloads).toBe(1)
    const old = await snapshot(page)
    await page.evaluate(async () => { await window.__aiPlayer?.seek(8_000_000); await window.__aiPlayer?.play() })
    await progresses(page)
    expect((await snapshot(page)).clock?.epoch).toBeGreaterThan(old.clock?.epoch ?? -1)
    await page.evaluate(() => { window.__aiPlayer?.pause(); window.__aiPlayer?.setPlaybackRate(1.25) })
    await expect.poll(async () => (await snapshot(page)).state).toBe('paused')
    await page.evaluate(() => window.__aiPlayer?.play())
    await progresses(page)
    await page.evaluate(() => window.__aiPlayer?.setPlaybackRate(1))
    expect((await snapshot(page)).errors).toEqual([])
    expect((await snapshot(page)).canvasSize).toEqual([1280,720])
  })

  test(`source size replacement, local File and native recovery (${isolated})`, async ({page}) => {
    await start(page,{isolated})
    for (const sample of ['motion-641x359-24.webm','motion-1280x720-30.webm','motion-640x360-30.webm']) {
      await page.evaluate(async sample => {
        const player=window.__aiPlayer, host=document.getElementById('ai-host')
        if(!player||!host)throw new Error('missing player')
        const bytes=await (await fetch(`/ai-media/${sample}`)).blob()
        await player.load({target:host,source:{kind:'file',file:new File([bytes],sample,{type:'video/webm'})},intent:'ai-enhance',aiModelBaseUrl:new URL('/models/',location.href).href,aiPostProcess:{interpolation:'off',superResolution:'x2',allowDegradation:false},customVideo:{renderer:'webgpu',maxDecodedFrames:12},subtitles:{enabled:true}})
        player.setMuted(true);await player.play()
      },sample)
      await progresses(page)
      const value = await snapshot(page)
      expect(value.aiStatus.superResolution.enabled).toBe(true)
      expect(value.ai?.outputWidth).toBe(Number(/motion-(\d+)x/.exec(sample)?.[1])*2)
    }
    await page.evaluate(() => window.__aiPlayer?.switchRenderMode({pipeline:'native'}))
    expect((await snapshot(page)).aiStatus.superResolution.available).toBe(false)
    await page.evaluate(() => window.__aiPlayer?.play())
    await expect.poll(async () => (await snapshot(page)).state).toBe('playing')
    expect((await snapshot(page)).errors).toEqual([])
  })

  test(`budget calibration changes actual stages (${isolated})`, async ({page}) => {
    await start(page,{isolated,degrade:'true',budget:'0.01'})
    const value=await snapshot(page)
    expect(value.ai?.state).toBe('degraded')
    expect(value.aiStatus.interpolation.enabled).toBe(false)
    expect(value.aiStatus.superResolution.enabled).toBe(false)
    expect(value.ai?.degradationReason).toBe('frame-budget-exceeded')
    await progresses(page)
  })
}

for (const isolated of ['false', 'true']) {
test(`full SDK movie submits nonblack canvas pixels after Seek (${isolated})`, async ({page}, info) => {
  await page.addInitScript(() => {
    const request = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (descriptor?: GPUDeviceDescriptor): Promise<GPUDevice> {
      const device = await request.call(this, descriptor); window.__readbackDevice = device; return device
    }
    const configure = GPUCanvasContext.prototype.configure
    GPUCanvasContext.prototype.configure = function (descriptor: GPUCanvasConfiguration): undefined {
      return configure.call(this, { ...descriptor, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC })
    }
  })
  await start(page, { isolated, sample: '/ai-media/sintel-trailer.mp4', mode: 'both', target: 'auto', ui: 'false', budget: '0.6', surface: 'output' })
  const pixels = await page.evaluate(async () => {
    const player = window.__aiPlayer, device = window.__readbackDevice
    const canvas = document.querySelector<HTMLCanvasElement>('#ai-host canvas'), context = canvas?.getContext('webgpu')
    if (!player || !device || !canvas || !context) throw new Error('SDK canvas readback fixture missing')
    // Native source reference at 25.5s is a bright rooftop scene. The 10.5s
    // reference is an intentionally dark title card and cannot meet this gate.
    player.pause(); await player.seek(25_450_000)
    const ready = new Promise<{ coloredPixels: number; totalPixels: number; timestamp: number }>((done, reject) => {
      const timeout = setTimeout(() => { remove(); reject(new Error('SDK pixel capture timed out')) }, 15000)
      const remove = player.on('videopresentation', ({sample}) => {
        if (sample.timestamp < 25_520_000) return
        player.pause(); remove(); clearTimeout(timeout)
        const width = canvas.width, height = canvas.height, stride = Math.ceil(width * 4 / 256) * 256
        const buffer = device.createBuffer({ size: stride * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
        try {
          const command = device.createCommandEncoder(); command.copyTextureToBuffer({ texture: context.getCurrentTexture() }, { buffer, bytesPerRow: stride }, { width, height })
          device.queue.submit([command.finish()])
          void buffer.mapAsync(GPUMapMode.READ).then(() => {
            const data = new Uint8Array(buffer.getMappedRange()); let coloredPixels = 0
            for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const offset = y * stride + x * 4; if ((data[offset] ?? 0) + (data[offset + 1] ?? 0) + (data[offset + 2] ?? 0) > 12) coloredPixels++ }
            buffer.unmap(); done({ coloredPixels, totalPixels: width * height, timestamp: sample.timestamp })
          }).catch(reject).finally(() => buffer.destroy())
        } catch (error) { buffer.destroy(); reject(error) }
      })
    })
    await player.play(); return ready
  })
  await info.attach('actual-sdk-canvas-pixels', { body: JSON.stringify(pixels), contentType: 'application/json' })
  await info.attach('actual-sdk-canvas', { body: await page.locator('#ai-host canvas').screenshot(), contentType: 'image/png' })
  expect(pixels.timestamp).toBeGreaterThanOrEqual(25_520_000)
  expect(pixels.coloredPixels / pixels.totalPixels).toBeGreaterThan(0.05)
  expect((await snapshot(page)).aiStatus.interpolation.enabled).toBe(true)
  expect((await snapshot(page)).aiStatus.superResolution.enabled).toBe(true)
})
}

for (const fault of ['missing','hash']) {
  test(`model ${fault} failure keeps ordinary playback recoverable`, async ({page}) => {
    await page.route('**/models/weights/rt4ksr/rt4ksr_x2.mxai',route => route.fulfill({status:fault==='missing'?404:200,body:fault==='missing'?'missing':'incorrect hash',contentType:'application/octet-stream'}))
    await start(page,{mode:'sr',ui:'false'})
    const value=await snapshot(page)
    expect(value.aiStatus.superResolution.enabled).toBe(false)
    expect(value.ai?.state).toBe('failed')
    expect(value.errors).toContain(fault==='missing'?'RENDERER_AI_MODEL_LOAD_FAILED':'RENDERER_AI_MODEL_HASH_MISMATCH')
    await progresses(page)
  })
}

for (const mode of ['sr', 'rife']) {
test(`real ${mode} device destruction stops AI and keeps the decoder/audio playable`, async ({page}) => {
  await page.addInitScript(() => {
    const original=GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice=async function (descriptor?: GPUDeviceDescriptor): Promise<GPUDevice> {
      const device=await original.call(this,descriptor)
      ;(window.__aiDevices ??= []).push(device)
      return device
    }
  })
  await start(page,{mode,ui:'false',degrade:'false',budget:'0.8'})
  await page.evaluate(() => { const device=window.__aiDevices?.at(-1); if(!device)throw new Error('device capture failed');device.destroy() })
  await page.waitForFunction(() => window.__aiSnapshot?.().ai?.state === 'failed')
  expect((await snapshot(page)).ai?.degradationReason).toBe('ai-device-lost')
  expect((await snapshot(page)).aiStatus.superResolution.enabled).toBe(false)
  expect((await snapshot(page)).aiStatus.interpolation.enabled).toBe(false)
  const enhanced=(await snapshot(page)).ai?.enhancedFrames
  await progresses(page)
  expect((await snapshot(page)).ai?.enhancedFrames).toBe(enhanced)
  expect((await snapshot(page)).audio?.renderedFrames).toBeGreaterThan(0)
})
}

test('production React demo opens a local video and exposes both effective AI toggles', async ({page},info) => {
  await page.addInitScript(() => localStorage.setItem('mx-player-max:locale','zh-CN'))
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/')
  await page.locator('input[type="file"][accept^="video/"]').setInputFiles(resolve('tests/media/generated/ai/motion-640x360-30.webm'))
  await page.locator('#playback-intent').selectOption('frame-access')
  const stage=page.locator('.player-stage')
  await stage.scrollIntoViewIfNeeded();await stage.hover()
  await expect(page.locator('.mxp-player-ui')).toHaveAttribute('data-mxp-state',/ready|paused|playing/,{timeout:60_000})
  await page.locator('[data-mxp-action="settings"]').click()
  await expect(page.getByRole('checkbox',{name:'超分辨率',exact:true})).toBeChecked({timeout:30_000})
  await expect(page.getByRole('checkbox',{name:'插帧',exact:true})).toBeChecked({timeout:30_000})
  await page.getByRole('checkbox',{name:'插帧',exact:true}).uncheck()
  await expect(page.getByRole('checkbox',{name:'插帧',exact:true})).not.toBeChecked()
  await page.getByRole('checkbox',{name:'插帧',exact:true}).check()
  await expect(page.getByRole('checkbox',{name:'插帧',exact:true})).toBeChecked()
  await info.attach('production-demo',{body:await page.screenshot(),contentType:'image/png'})
})

test('AI graph initialization failure returns a stable error while ordinary frames still play', async ({page}) => {
  await page.addInitScript(() => { GPUDevice.prototype.createComputePipeline = () => { throw new Error('injected graph initialization failure') } })
  await start(page,{mode:'sr',ui:'false'})
  const value=await snapshot(page)
  expect(value.ai?.state).toBe('failed')
  expect(value.aiStatus.superResolution.enabled).toBe(false)
  expect(value.errors).toContain('RENDERER_AI_PIPELINE_FAILED')
  await progresses(page)
})

test('a rejected asynchronous AI completion reports one SDK error and preserves ordinary playback', async ({page}) => {
  await page.addInitScript(() => {
    const computeEncoders = new WeakSet<GPUCommandEncoder>(), computeBuffers = new WeakSet<GPUCommandBuffer>(), submittedCompute = new WeakMap<GPUQueue, boolean>()
    const begin = GPUCommandEncoder.prototype.beginComputePass, finish = GPUCommandEncoder.prototype.finish
    const submit = GPUQueue.prototype.submit, done = GPUQueue.prototype.onSubmittedWorkDone
    GPUCommandEncoder.prototype.beginComputePass = function (descriptor?: GPUComputePassDescriptor): GPUComputePassEncoder {
      const pass = begin.call(this, descriptor); computeEncoders.add(this); return pass
    }
    GPUCommandEncoder.prototype.finish = function (descriptor?: GPUCommandBufferDescriptor): GPUCommandBuffer {
      const buffer = finish.call(this, descriptor); if (computeEncoders.has(this)) computeBuffers.add(buffer); return buffer
    }
    GPUQueue.prototype.submit = function (commands: Iterable<GPUCommandBuffer>): undefined {
      const buffers = Array.from(commands), result = submit.call(this, buffers)
      submittedCompute.set(this, buffers.some(buffer => computeBuffers.has(buffer)))
      return result
    }
    GPUQueue.prototype.onSubmittedWorkDone = function (): Promise<undefined> {
      const actual = done.call(this)
      if (!window.__aiRejectNextCompletion || !submittedCompute.get(this)) return actual
      submittedCompute.delete(this); window.__aiRejectNextCompletion = false
      // Let real GPU work finish before injecting the completion failure.
      return actual.then(() => { throw new Error('injected AI completion failure') })
    }
  })
  await start(page, { mode: 'sr', ui: 'false', degrade: 'false', budget: '0.6' })
  await page.evaluate(() => { window.__aiRejectNextCompletion = true })
  await page.waitForFunction(() => window.__aiSnapshot?.().ai?.state === 'failed')
  await progresses(page)
  const value = await snapshot(page)
  expect(value.aiStatus.superResolution.enabled).toBe(false)
  expect(value.errors.filter(code => code === 'RENDERER_AI_PIPELINE_FAILED')).toHaveLength(1)
  expect(value.ai?.gpuCompletions?.rejectedGpuOutputs).toBe(1)
  expect(value.ai?.gpuCompletions?.inFlightGpuOutputs).toBe(0)
  expect(value.audio?.underruns).toBe(0)
  expect(value.audio?.overflows).toBe(0)
  expect(value.audio?.renderedFrames).toBeGreaterThan(0)
})
