import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve, dirname } from 'node:path'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { assertWorkspaceDataPath } from './windows-chrome-paths.mjs'
const stamp = new Date().toISOString().replaceAll(':', '-')
const output = assertWorkspaceDataPath(resolve('.'), process.argv.find(a => a.startsWith('--output='))?.slice(9) ?? `docs/development/evidence/rife-vp9-av1-2026-11-15/scene-structure-${stamp}`)
await mkdir(dirname(output), { recursive: true }); await mkdir(output)
const source = await sourceFingerprint(resolve('.'))
const sha = async file => createHash('sha256').update(await readFile(file)).digest('hex')
const models = { rife: await sha('packages/postprocess/assets/weights/rife/rife_v4.25.mxai') }
let report
try {
  report = await withWebGpuPage(page => page.evaluate(async () => {
    const { motionTruth, truthCases } = await import('/fixtures/analytic-motion.mjs')
    const { motionQuality } = await import('/tooling/motion-quality.mjs')
    const { parseMxai, WebGpuInterpolationStage, GpuSceneCutDetector, AiPipeline, measureSceneCut } = await import('/postprocess/index')
    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter || adapter.info.isFallbackAdapter) throw new Error('Physical GPU required')
    const device = await adapter.requestDevice(), errors = []
    device.addEventListener('uncapturederror', e => errors.push(e.error.message))
    const model = parseMxai(new Uint8Array(await (await fetch('/weights/rife/rife_v4.25.mxai')).arrayBuffer()))
    const raw = new WebGpuInterpolationStage({ device, model, sceneCutProtection: 'off' })
    const guarded = new WebGpuInterpolationStage({ device, model })
    let first, second
    const pipeline = new AiPipeline({ upstream: { epoch: 0, endOfStream: true, peekAt: () => first, peekNext: () => second }, interpolation: guarded, allowDegradation: false })
    const detector = new GpuSceneCutDetector(device)
    const fixtureReference = await (await fetch('/fixtures/scene-cut-reference.json')).json()
    const grid = (pixels, width, height) => { const rgb = []; for(let y=0;y<18;y++)for(let x=0;x<32;x++){const at=(Math.floor((y+.5)*height/18)*width+Math.floor((x+.5)*width/32))*4;for(let c=0;c<3;c++)rgb.push(pixels[at+c]/255)}return rgb }
    const texture = (pixels, width, height) => {
      const value = device.createTexture({ size: [width, height], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC })
      device.queue.writeTexture({ texture: value }, pixels, { bytesPerRow: width * 4 }, [width, height]); return { texture: value, width, height }
    }
    const read = async frame => {
      if(frame.location==='cpu') { const canvas=new OffscreenCanvas(frame.frame.displayWidth,frame.frame.displayHeight),ctx=canvas.getContext('2d');ctx.drawImage(frame.frame,0,0);return ctx.getImageData(0,0,canvas.width,canvas.height).data }
      const stride=Math.ceil(frame.width*4/256)*256,buffer=device.createBuffer({size:stride*frame.height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})
      try {const encoder=device.createCommandEncoder();encoder.copyTextureToBuffer({texture:frame.texture},{buffer,bytesPerRow:stride},[frame.width,frame.height]);device.queue.submit([encoder.finish()]);await buffer.mapAsync(GPUMapMode.READ);const mapped=new Uint8Array(buffer.getMappedRange()),pixels=new Uint8Array(frame.width*frame.height*4);for(let y=0;y<frame.height;y++)pixels.set(mapped.subarray(y*stride,y*stride+frame.width*4),y*frame.width*4);return pixels}finally{if(buffer.mapState==='mapped')buffer.unmap();buffer.destroy()}
    }
    const images=[],metrics=[],cases=[],latency=[]
    const metricsCase = async (name, a, b, width, height) => {
      const ta=texture(a,width,height),tb=texture(b,width,height)
      try {const expected=measureSceneCut(grid(a,width,height),grid(b,width,height)),observed=await detector.detect(ta,tb,0)
        const errors=['meanAbsoluteRgb','changedFraction','chromaHistogramDistance'].map(key=>Math.abs(expected[key]-observed[key]))
        errors.push(Math.abs(expected.structure.chromaticDelta-observed.structure.chromaticDelta))
        const ca=expected.structure.maximumLuminanceCorrelation,cb=observed.structure.maximumLuminanceCorrelation
        const correlationError=ca===null||cb===null?(ca===cb?0:1):Math.abs(ca-cb)
        metrics.push({name,size:[width,height],expected,observed,maximumError:Math.max(...errors),correlationError,passed:Math.max(...errors)<2e-6&&correlationError<2e-4&&expected.cut===observed.cut&&expected.structure.flatAchromaticEndpoint===observed.structure.flatAchromaticEndpoint})
      }finally{ta.texture.destroy();tb.texture.destroy()}
    }
    try {
      for(const fixture of fixtureReference.fixtures){const bytes=rgb=>{const p=new Uint8Array(32*18*4);for(let i=0;i<576;i++){for(let c=0;c<3;c++)p[i*4+c]=Math.round(rgb[i*3+c]*255);p[i*4+3]=255}return p};await metricsCase(fixture.name,bytes(fixture.a),bytes(fixture.b),32,18)}
      let epoch=0
      for(const [width,height] of [[65,67],[641,359],[1280,720]])for(const name of truthCases){
        const truth=motionTruth(name,width,height)
        await metricsCase(name,truth.a,truth.b,width,height)
        const bitmap=bytes=>{const canvas=new OffscreenCanvas(width,height);canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes),width,height),0,0);return canvas}
        first={location:'cpu',frame:new VideoFrame(bitmap(truth.a),{timestamp:0}),timestamp:0};second={location:'cpu',frame:new VideoFrame(bitmap(truth.b),{timestamp:33334}),timestamp:33334}
        pipeline.reset(++epoch);pipeline.resume();raw.reset(epoch)
        const before=pipeline.diagnostics,referenceOutput=await raw.synthesize(first,second,.5,epoch)
        let guardedOutput
        try {
          await pipeline.frameAt(0,epoch) // prepare decision on the endpoint, without counting an intermediate
          guardedOutput=await pipeline.frameAt(16667,epoch)
          if(!guardedOutput)throw new Error('Missing protected result')
          const referencePixels=await read(referenceOutput),protectedPixels=await read(guardedOutput)
          const masks={motion:truth.motionMask,edges:truth.edgeMask}
          const rawQuality=motionQuality(referencePixels,truth.middle,width,height,masks),protectedQuality=motionQuality(protectedPixels,truth.middle,width,height,masks)
          const equality=motionQuality(protectedPixels,referencePixels,width,height)
          const generated=pipeline.diagnostics.interpolatedFrames-before.interpolatedFrames
          cases.push({name,size:[width,height],epoch,reference:truth.reference,switchTime:truth.switchTime,rawQuality,protectedQuality,rawEquality:equality,generated,sceneCut:pipeline.diagnostics.sceneCut,
            passed:truth.cut?guardedOutput===first&&generated===0&&protectedQuality.exact:generated===1&&equality.exact})
          if(width===641&&['gray-cut','clipped-flash','occlusion-reveal','gray-pan'].includes(name)){
            const canvas=new OffscreenCanvas(width*2,height*2),ctx=canvas.getContext('2d');for(const [i,pixels] of [truth.a,truth.middle,referencePixels,protectedPixels].entries())ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels),width,height),(i%2)*width,Math.floor(i/2)*height)
            const blob=await canvas.convertToBlob({type:'image/png'}),bytes=new Uint8Array(await blob.arrayBuffer());let data='';for(let offset=0;offset<bytes.length;offset+=8192)data+=String.fromCharCode(...bytes.subarray(offset,offset+8192));images.push({name:name+'.png',data:btoa(data)})
          }
        }finally{if(guardedOutput?.location==='gpu')guardedOutput.release();if(referenceOutput.location==='gpu')referenceOutput.release();first.frame.close();second.frame.close()}
      }
      const steady=motionTruth('local-motion',1280,720),a=texture(steady.a,1280,720),b=texture(steady.b,1280,720)
      try{for(let i=0;i<110;i++){const started=performance.now();await detector.detect(a,b,0);if(i>=10)latency.push(performance.now()-started)}}finally{a.texture.destroy();b.texture.destroy()}
      return {adapter:adapter.info,metrics,cases,latency,errors,images,qualityMethod:'Independent analytic t=.5 reference; encoded RGB8 PSNR; nonoverlapping local8x8 BT709 luminance SSIM, unbiased moments; region masks derive endpoint changes/ground-truth edges. No natural-video objective claim. Sheet cells A, truth, RIFE off, protected. Scores are observations; gates require cut ownership/counting or unchanged full-model output.'}
    }finally{detector.close();pipeline.close();raw.close();device.destroy()}
  }),{routes:{'/postprocess/':resolve('packages/postprocess/dist'),'/weights/':resolve('packages/postprocess/assets/weights'),'/fixtures/':resolve('packages/postprocess/tests/fixtures'),'/tooling/':resolve('scripts/quality')}})
  for(const item of report.images)await writeFile(resolve(output,item.name),Buffer.from(item.data,'base64'),{flag:'wx'})
  delete report.images
}catch(error){report={passed:false,error:String(error)}}
const sourceAtEnd=await sourceFingerprint(resolve('.'))
const passed=source===sourceAtEnd&&report.metrics?.every(item=>item.passed)&&report.cases?.every(item=>item.passed)&&report.errors?.length===0
await writeFile(resolve(output,'report.json'),JSON.stringify({source,sourceAtEnd,models,...report,passed},null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify({output,passed,metricFailures:report.metrics?.filter(item=>!item.passed),caseFailures:report.cases?.filter(item=>!item.passed),error:report.error,errors:report.errors},null,2))
if(!passed)process.exitCode=1
