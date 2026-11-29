import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { assertWorkspaceDataPath } from './windows-chrome-paths.mjs'
const root=fileURLToPath(new URL('../..',import.meta.url))
const directory=assertWorkspaceDataPath(root,'docs/development/evidence/ai-usability-2026-11-14/boundaries')
const fingerprint=await sourceFingerprint(root)
const report=await withWebGpuPage(page=>page.evaluate(async()=>{
  const adapter=await navigator.gpu.requestAdapter()
  if(!adapter||adapter.info.isFallbackAdapter)throw new Error('Physical GPU required')
  const device=await adapter.requestDevice()
  const errors=[];device.addEventListener('uncapturederror',event=>errors.push(event.error.message))
  const {parseMxai}=await import('/postprocess/assets/mxai')
  const {WebGpuInterpolationStage,WebGpuSuperResolutionStage}=await import('/postprocess/gpu/stages')
  const {createGpuHelpers}=await import('/helpers.js')
  const {readRgba8}=createGpuHelpers(device)
  const results=[]
  for(const mode of ['sr','rife']){
    const path=mode==='sr'?'rt4ksr/rt4ksr_x2.mxai':'rife/rife_v4.25.mxai'
    const model=parseMxai(new Uint8Array(await(await fetch('/weights/'+path)).arrayBuffer()))
    const stage=mode==='sr'?new WebGpuSuperResolutionStage({device,model}):new WebGpuInterpolationStage({device,model})
    for(const [width,height] of [[65,63],[641,359]]){
      const multiple=mode==='sr'?2:64,pw=Math.ceil(width/multiple)*multiple,ph=Math.ceil(height/multiple)*multiple,scale=mode==='sr'?2:1
      const make=(w,h,shift)=>{
        const bytes=new Uint8Array(w*h*4)
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=(y*w+x)*4;if(x<width&&y<height){bytes[p]=(x*3+shift)%256;bytes[p+1]=(y*2+shift)%256;bytes[p+2]=(x+y+shift)%256}bytes[p+3]=255}
        const texture=device.createTexture({size:{width:w,height:h},format:'rgba8unorm',usage:6})
        device.queue.writeTexture({texture},bytes,{bytesPerRow:w*4},{width:w,height:h})
        return{location:'gpu',texture,width:w,height:h,timestamp:shift?41667:0,release(){}}
      }
      const inputs=[make(width,height,0),make(width,height,13),make(pw,ph,0),make(pw,ph,13)]
      const run=async(a,b)=>mode==='sr'?stage.process(a,0):stage.synthesize(a,b,.5,0)
      let native,padded
      try{
        native=await run(inputs[0],inputs[1]);const readNative=await readRgba8(native.texture,native.width,native.height)
        padded=await run(inputs[2],inputs[3]);const readPadded=await readRgba8(padded.texture,padded.width,padded.height)
        let maxError=0
        for(let y=0;y<height*scale;y++)for(let x=0;x<width*scale;x++)for(let c=0;c<3;c++)maxError=Math.max(maxError,Math.abs(readNative(x,y,c)-readPadded(x,y,c)))
        results.push({mode,width,height,paddedWidth:pw,paddedHeight:ph,outputWidth:native.width,outputHeight:native.height,maxError,pass:maxError<=1/255&&native.width===width*scale&&native.height===height*scale,method:'Implicit right/bottom zero pad and crop compared against explicitly padded input on the real GPU'})
      }finally{native?.release();padded?.release();inputs.forEach(input=>input.texture.destroy())}
    }
    stage.close()
  }
  device.destroy();return{adapter:adapter.info,results,errors}
}),{routes:{'/postprocess/':resolve(root,'packages/postprocess/dist'),'/weights/':resolve(root,'packages/postprocess/assets/weights')}})
await mkdir(directory,{recursive:true})
await writeFile(resolve(directory,`gpu-boundaries-${Date.now()}.json`),JSON.stringify({sourceFingerprint:fingerprint,...report},null,2)+'\n')
console.log(JSON.stringify(report,null,2))
if(report.errors.length||report.results.some(r=>!r.pass))process.exitCode=1
