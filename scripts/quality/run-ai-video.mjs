import { chromium } from '@playwright/test'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { createWindowsChromePaths, windowsChromeLaunchOptions, assertWorkspaceDataPath } from './windows-chrome-paths.mjs'
import { observeChromeProcessCpu } from './chrome-process-cpu.mjs'
import { observeGpuTelemetry } from './gpu-telemetry.mjs'
import { reserveVideoDirectory, buildIdentity, probeVideo, requireSustainedMedia, installGpuMethodProfile, installGpuValidationObserver } from './ai-video-support.mjs'
import { installGpuDrawCompletionObserver } from './gpu-draw-completion.mjs'
import { snapshotElapsedMs, observedSubmissionTiming } from './ai-video-timing.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length+3) ?? fallback
const modes = option('modes','sr,rife,both').split(',')
const samples = option('samples','motion-1280x720-30.webm,motion-640x360-24.webm').split(',')
const seconds = Number(option('seconds','40'))
const playbackRate = Number(option('rate','1'))
const environments = option('isolated','false,true').split(',').map(a=>a==='true')
const cases = option('matrix','').split(',').filter(Boolean).map(value=>{const [mode,sample,target='60']=value.split(':');return{mode,sample,target}})
const testCases=cases.length?cases:modes.flatMap(mode=>samples.map(sample=>({mode,sample,target:option('target','60')})))
if (testCases.some(c=>!['sr','rife','both'].includes(c.mode)||! /^[\w.-]+\.(webm|mp4)$/.test(c.sample)||!['60','120','auto'].includes(c.target)) || !Number.isFinite(seconds) || seconds < 5 || ![1,1.25].includes(playbackRate)) throw new Error('Invalid AI video runner arguments')
const runId = new Date().toISOString().replaceAll(':','-')
const directory = assertWorkspaceDataPath(root,option('output',`docs/development/evidence/ai-usability-2026-11-14/video-${runId}`))
await reserveVideoDirectory(root, directory)
const paths = createWindowsChromePaths(root,{...process.env, MXP_CHROME_BACKGROUND:'1', MXP_CHROME_OUTPUT_DIR:directory})
const fingerprint = await sourceFingerprint(root)
const instrumented = option('instrumented', 'false') === 'true'
const observeDraws = option('draw-completion', 'true') === 'true'
const servedBuild = await buildIdentity(resolve(root, 'apps/demo/dist'))
const media = {}
try {
  for (const sample of [...new Set(testCases.map(value => value.sample))]) {
    media[sample] = await probeVideo(root, resolve(root, 'tests/media/generated/ai', sample), paths.environment,
      { ffmpegPath: option('probe-tool', resolve(root, '.release-tmp/chrome-windows/tools/ffmpeg.exe')) })
    requireSustainedMedia(media[sample].durationSeconds, seconds, playbackRate, option('controls', 'false') === 'true', option('loop', 'true') === 'true')
  }
} catch (error) {
  await writeFile(resolve(directory, 'preflight-failed.json'), JSON.stringify({ sourceFingerprint: fingerprint, servedBuild, media, error: String(error) }, null, 2) + '\n', { flag: 'wx' })
  throw error
}
const models = Object.fromEntries(await Promise.all(['rt4ksr/rt4ksr_x2.mxai','rife/rife_v4.25.mxai'].map(async p => [p, createHash('sha256').update(await readFile(resolve(root,'packages/postprocess/assets/weights',p))).digest('hex') ])))
const server = spawn(process.execPath,[resolve(root,'apps/demo/node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4189','--strictPort'], { cwd:resolve(root,'apps/demo'), env:paths.environment, windowsHide:true, stdio:['ignore','pipe','pipe'] })
let serverLog = ''
server.stdout.on('data',d=>{serverLog+=d}); server.stderr.on('data',d=>{serverLog+=d})
let browser
try {
  for (let i=0; i<120; i++) {
    if (server.exitCode!==null) throw new Error(`AI preview exited: ${serverLog}`)
    try { if ((await fetch('http://127.0.0.1:4189')).ok) break } catch {}
    await new Promise(r=>setTimeout(r,250))
  }
  await mkdir(directory,{recursive:true})
  browser = await chromium.launch({ ...windowsChromeLaunchOptions(paths), channel:'chrome', headless:true, args:[...windowsChromeLaunchOptions(paths).args, ...(option('chrome-mute','true')==='true'?['--mute-audio']:[]),'--autoplay-policy=no-user-gesture-required'] })
  const cdp = await browser.newBrowserCDPSession()
  const processes = await cdp.send('SystemInfo.getProcessInfo')
  await setPriority(processes.processInfo.map(p=>p.id))
  const hardware = await cdp.send('SystemInfo.getInfo')
  await writeFile(resolve(directory,'environment.json'), JSON.stringify({ sourceFingerprint:fingerprint, models, media, servedBuild, instrumented, observeDraws, instrumentationScope:'Optional CPU WebGPU method durations and existing map waits. Independent draw-command observer adds completion notifications for actual render submissions, without GPU commands or timestamp queries; not physical scanout.', browser:browser.version(), headless:true, mute:'SDK setMuted(true) and --mute-audio; real AudioWorklet and PCM remain active', processPriority:'BelowNormal', loadContext:process.env.MXP_CHROME_LOAD_CONTEXT ?? 'user-idle', dataRoot:paths.dataRoot, gpu:hardware.gpu },null,2)+'\n')
  let failedCases=0
  for (const {mode,sample,target} of testCases) for (const isolated of environments) {
    const name = `${mode}-${sample.replace(/\.(webm|mp4)$/,'')}-${target}-${isolated?'isolated':'non-isolated'}`
    const page = await browser.newPage({ viewport:{width:1365,height:900} })
    await page.addInitScript(installGpuValidationObserver)
    if (observeDraws) await page.addInitScript(installGpuDrawCompletionObserver)
    if (instrumented) await page.addInitScript(installGpuMethodProfile)
    const pageCdp=await page.context().newCDPSession(page)
    await pageCdp.send('Performance.enable')
    await page.route('**/favicon.ico',route=>route.fulfill({status:204,body:''}))
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))})
    let cpu, gpu, initial, final, failure = null, summary=null
    const curve=[], controls=[]
    try {
      cpu = await observeChromeProcessCpu(browser)
      gpu = await observeGpuTelemetry(paths.environment)
      const params = new URLSearchParams({ aiAcceptance:'video', mode, scene:option('scene','conservative'), detector:option('detector','planar-preferred'), sample:`${option('sample-prefix','/ai-media/')}${sample}`, isolated:String(isolated), degrade:option('degrade','false'), target, budget:option('budget','0.6'), surface:option('surface','output') })
      params.set('input-width', String(media[sample].width)); params.set('input-height', String(media[sample].height))
      await page.goto(`http://127.0.0.1:4189/?${params}`)
      await page.locator('#ai-start').click({noWaitAfter:true})
      await page.waitForFunction(()=>document.body.dataset.status==='running'||document.body.dataset.status==='failed',undefined,{timeout:60_000})
      if (await page.evaluate(()=>document.body.dataset.status==='failed')) throw new Error((await page.evaluate(()=>window.__aiSnapshot?.().errors ?? ['AI startup failed'])).join('; '))
      await page.evaluate(rate=>window.__aiPlayer.setPlaybackRate(rate),playbackRate)
      await setPriority((await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(p=>p.id))
      await page.waitForFunction(()=> (window.__aiSnapshot?.().presentedFrames ?? 0)>10,undefined,{timeout:30_000})
      initial = await page.evaluate(()=>({ ...window.__aiSnapshot(), drawCompletions: window.__aiDrawCompletion?.() ?? null }))
      const started = Date.now()
      let lastCount=initial.presentedFrames, stagnant=0, sought=false, paused=false, switched=false, restoreRateAt=Infinity, activeMs=0, lastAt=0, previous=initial, pcmMicros=0, pcmWallMs=0
      while (seconds>=1800?activeMs < seconds*1000:lastAt < seconds*1000) {
        await new Promise(r=>setTimeout(r,1000))
        const snapshot = await page.evaluate(()=>{ const draws = window.__aiDrawCompletion?.(); return { ...window.__aiSnapshot(), drawCompletions: draws ? { ...draws, recent: undefined } : null } })
        const hostAt=Date.now()-started, at=snapshotElapsedMs(initial,snapshot)
        const enabled = s => s.state==='playing' && (mode==='rife'||s.aiStatus?.superResolution.enabled===true) && (mode==='sr'||s.aiStatus?.interpolation.enabled===true)
        if(previous&&enabled(snapshot)&&enabled(previous)&&(snapshot.ai?.enhancedFrames??0)>(previous.ai?.enhancedFrames??0)&&snapshot.clock?.epoch===previous.clock?.epoch) activeMs+=at-lastAt
        if(previous&&snapshot.clock?.epoch===previous.clock?.epoch&&snapshot.audio?.renderedFrames>=previous.audio?.renderedFrames&&snapshot.state==='playing'&&previous.state==='playing') { pcmMicros+=(snapshot.audio.renderedFrames-previous.audio.renderedFrames)*1_000_000/snapshot.audio.outputSampleRate/(snapshot.clock?.playbackRate??1);pcmWallMs+=at-lastAt }
        const metrics=await pageCdp.send('Performance.getMetrics').catch(()=>({metrics:[]}))
        curve.push({ at,hostAt,activeMs,pcmMicros,...snapshot,presentationIntervalsMs:undefined,jsHeapBytes:metrics.metrics.find(m=>m.name==='JSHeapUsedSize')?.value??null })
        previous=snapshot;lastAt=at
        await writeFile(resolve(directory,`${name}.progress.json`),JSON.stringify(curve.at(-1),null,2)+'\n')
        if (snapshot.presentedFrames===lastCount) stagnant++; else stagnant=0
        lastCount=snapshot.presentedFrames
        if(snapshot.state==='ended'&&option('loop','true')==='false')break
        if (stagnant>=15) throw new Error('AI playback made no presentation progress for 15 seconds')
        if(seconds>=1800&&(Date.now()-started>seconds*1200+60_000||snapshot.ai?.state==='failed'||snapshot.ai?.state==='degraded'))throw new Error('AI long run exceeded its active-time allowance or lost its requested AI stages')
        if (option('loop','true')==='true'&&((snapshot.currentTime ?? 0)>(snapshot.decision?.media.duration ?? 60_000_000)-500_000 || snapshot.state==='ended')) {
          const then=Date.now(); await page.evaluate(async()=>{await window.__aiPlayer.seek(0);await window.__aiPlayer.play()});controls.push({action:'loop-seek',ms:Date.now()-then})
          controls.at(-1).at=Date.now()-started
          previous=null
        }
        if (option('controls','false')==='true' && !sought && Date.now()-started>seconds*1000/3) {
          const then=Date.now(); await page.evaluate(()=>window.__aiPlayer.seek(10_000_000));controls.push({action:'seek',ms:Date.now()-then});sought=true
          previous=null
        }
        if (option('controls','false')==='true' && !paused && Date.now()-started>seconds*2000/3) {
          await page.evaluate(()=>window.__aiPlayer.pause());await new Promise(r=>setTimeout(r,300));await page.evaluate(async()=>{window.__aiPlayer.setPlaybackRate(1.25);await window.__aiPlayer.play()});controls.push({action:'pause-resume-rate',rate:1.25});paused=true;restoreRateAt=Date.now()+5000
          previous=null
        }
        if (Date.now()>=restoreRateAt) { await page.evaluate(rate=>window.__aiPlayer.setPlaybackRate(rate),playbackRate);controls.push({action:'restore-rate',rate:playbackRate});restoreRateAt=Infinity;previous=null }
        if (option('controls','false')==='true' && !switched && Date.now()-started>seconds*1000/2) {
          const then=Date.now()
          await page.evaluate(async mode=>{
            await window.__aiPlayer.setAiPostProcess({interpolation:false,superResolution:false})
            await window.__aiPlayer.setAiPostProcess({interpolation:mode!=='sr',superResolution:mode!=='rife'})
          },mode)
          controls.push({action:'off-on',at:Date.now()-started,ms:Date.now()-then});switched=true
          previous=null
        }
      }
      final=await page.evaluate(()=>({ ...window.__aiSnapshot(), drawCompletions: window.__aiDrawCompletion?.() ?? null }))
      await page.screenshot({path:resolve(directory,`${name}.png`)})
      const timing=observedSubmissionTiming(initial,final), elapsed=timing.wallSeconds
      const fps=timing.fps
      const enhanced=(final.ai?.enhancedFrames ?? 0)-(initial.ai?.enhancedFrames ?? 0)
      const interpolated=(final.ai?.interpolatedFrames ?? 0)-(initial.ai?.interpolatedFrames ?? 0)
      const targetFps=final.ai?.targetFps??0
      const requiredFps=Number(option('min-fps',String(targetFps*.95)))
      const pcmRealtimeRatio=pcmMicros/Math.max(1,pcmWallMs*1000)
      const completedDrawFps = observeDraws ? timing.completedDrawFps : null
      const drawSubmissionAgreement = observeDraws ? (final.drawCompletions?.submittedDraws ?? 0) - (initial.drawCompletions?.submittedDraws ?? 0) === final.presentedFrames - initial.presentedFrames : null
      const performancePassed=fps>=requiredFps && pcmRealtimeRatio>=.97 && (!observeDraws || completedDrawFps >= requiredFps)
      summary={fps,completedDrawFps,drawSubmissionAgreement,enhanced,interpolated,sceneCut:final.ai?.sceneCut??null,activeSeconds:activeMs/1000,wallSeconds:elapsed,targetFps,requiredFps,pcmRealtimeRatio,performancePassed,playbackRate,generatedOutputSize:[final.ai?.outputWidth,final.ai?.outputHeight],canvasSize:final.canvasSize,physicalScanout:'not measured; headless render submission and GPU completion only'}
      if (enhanced<100) failure='Fewer than 100 real enhanced frames'
      if (mode!=='sr' && interpolated<100) failure='Fewer than 100 genuine intermediate frames'
      if (final.errors.length || errors.length) failure=`Runtime errors: ${[...final.errors,...errors].join('; ')}`
      if ((final.audio?.renderedFrames ?? 0)<=0) failure='No actual PCM consumption'
      if ((final.audio?.underruns ?? 0)>0 || (final.audio?.overflows ?? 0)>0 || (final.renderer?.fallbackCount ?? 0)>0 || (final.renderer?.invalidFrames ?? 0)>0) failure='Audio underrun/overflow or renderer fallback/invalid frame occurred'
      if (option('degrade','false')==='false' && (final.ai?.state!=='ready'||(mode!=='rife'&&!final.aiStatus?.superResolution.enabled)||(mode!=='sr'&&!final.aiStatus?.interpolation.enabled))) failure='The requested real AI stages were not active at completion'
      if (observeDraws && (!initial.drawCompletions?.available || !final.drawCompletions?.available || !drawSubmissionAgreement || final.drawCompletions.rejectedDraws || final.drawCompletions.errors.length)) failure='Actual GPU render completion observation failed or disagreed with successful renderer submissions'
      const scale = mode === 'rife' ? 1 : 2
      const expectedSize = [media[sample].width * scale, media[sample].height * scale]
      if (option('surface','output') === 'output' && option('degrade','false') === 'false' && (JSON.stringify(summary.generatedOutputSize) !== JSON.stringify(expectedSize) || JSON.stringify(summary.canvasSize) !== JSON.stringify(expectedSize))) failure='Actual full-model output or canvas dimensions differ from the probed media dimensions'
      if(option('performance','true')==='true'&&!performancePassed)failure='Published FPS or real-time PCM consumption was not sustained'
      if (seconds>=1800 && (activeMs<seconds*1000||curve.some(p=>p.ai?.state==='failed'||p.ai?.state==='degraded')||!performancePassed)) failure='Long run did not sustain its published AI mode/FPS'
      console.log(`${name}: ${fps.toFixed(2)} FPS, enhanced=${enhanced}, intermediates=${interpolated}, ${failure ?? 'completed'}`)
    } catch(e) {final=await page.evaluate(()=>window.__aiSnapshot?.()).catch(()=>null);failure=e instanceof Error?e.message:String(e);console.error(`${name}: ${failure}`)}
    finally {
      const cpuResult = cpu ? await cpu.stop() : null
      const gpuResult = gpu ? await gpu.stop() : null
      const fingerprintAtEnd = await sourceFingerprint(root)
      if (fingerprintAtEnd !== fingerprint) failure = [failure, 'Source changed during this run; evidence cannot validate a frozen delivery'].filter(Boolean).join('; ')
      const servedBuildAtEnd = await buildIdentity(resolve(root, 'apps/demo/dist'))
      if (servedBuildAtEnd.sha256 !== servedBuild.sha256) failure = [failure, 'Served build changed during this run'].filter(Boolean).join('; ')
      const methodProfile = instrumented ? await page.evaluate(() => window.__aiGpuMethodProfile?.()).catch(() => null) : null
      const gpuValidation = await page.evaluate(() => window.__aiGpuValidation?.()).catch(() => null)
      if (!gpuValidation || gpuValidation.count > 0) failure = [failure, 'Asynchronous GPU validation observer missing or reported errors'].filter(Boolean).join('; ')
      if(failure!==null)failedCases++
      await writeFile(resolve(directory,`${name}.json`),JSON.stringify({sourceFingerprint:fingerprint,sourceFingerprintAtEnd:fingerprintAtEnd,models,media:media[sample],servedBuild:servedBuild.sha256,servedBuildAtEnd:servedBuildAtEnd.sha256,instrumented,observeDraws,methodProfile,gpuValidation,mode,sample,isolated,seconds,summary,initial,final,curve,controls,cpu:cpuResult,gpu:gpuResult,consoleErrors:errors,validation:{passed:failure===null,reason:failure}},null,2)+'\n')
      await page.evaluate(()=>{window.__aiUi?.destroy();window.__aiPlayer?.destroy();window.__aiPlayer=undefined}).catch(()=>{})
      await pageCdp.detach().catch(()=>{})
      await page.close()
    }
  }
  if(failedCases)process.exitCode=1
} finally {
  await browser?.close()
  server.kill()
  await writeFile(resolve(directory,'server.log'),serverLog)
}
async function setPriority(ids) {
  if (process.platform!=='win32') return
  const safe=ids.filter(i=>Number.isSafeInteger(i)&&i>0)
  const result = await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',`& '${resolve(root,'scripts/quality/configure-chrome-processes.ps1').replaceAll("'","''")}' -ProcessIds @(${safe.join(',')})`],{windowsHide:true,env:paths.environment})
  await writeFile(resolve(directory,`process-policy-${Date.now()}.jsonl`),result.stdout)
}
