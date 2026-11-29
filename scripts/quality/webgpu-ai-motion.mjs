import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createWindowsChromePaths } from './windows-chrome-paths.mjs'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'
const root=fileURLToPath(new URL('../..',import.meta.url))
const directory=resolve(root,'docs/development/evidence/ai-usability-2026-11-14/motion-quality')
const fingerprint=await sourceFingerprint(root)
const paths=createWindowsChromePaths(root)
const frames=resolve(root,'.release-tmp/chrome-windows/ai/motion-frames')
await mkdir(frames,{recursive:true})
for(const [name,first] of [['occlusion-rotation',90],['hard-cut',149]]){
  await promisify(execFile)(resolve(root,'.release-tmp/chrome-windows/tools/ffmpeg.exe'),['-hide_banner','-loglevel','error','-y','-ss',String(first/30),'-i',resolve(root,'tests/media/generated/ai/motion-640x360-30.webm'),'-vsync','0','-frames:v','2','-threads','2',resolve(frames,`${name}-%d.png`)],{windowsHide:true,env:paths.environment})
}
const models=Object.fromEntries(await Promise.all(['rt4ksr/rt4ksr_x2.mxai','rife/rife_v4.25.mxai'].map(async path=>[path,createHash('sha256').update(await readFile(resolve(root,'packages/postprocess/assets/weights',path))).digest('hex')])))
const report=await withWebGpuPage(page=>page.evaluate(async()=>{
  const adapter=await navigator.gpu.requestAdapter()
  if(!adapter||adapter.info.isFallbackAdapter)throw new Error('Real GPU required')
  const device=await adapter.requestDevice()
  const errors=[];device.addEventListener('uncapturederror',event=>errors.push(event.error.message))
  const {parseMxai}=await import('/postprocess/assets/mxai')
  const {WebGpuInterpolationStage,WebGpuSuperResolutionStage}=await import('/postprocess/gpu/stages')
  const {createGpuHelpers}=await import('/helpers.js')
  const {readRgba8}=createGpuHelpers(device)
  const load=async path=>parseMxai(new Uint8Array(await(await fetch('/weights/'+path)).arrayBuffer()))
  const rife=new WebGpuInterpolationStage({device,model:await load('rife/rife_v4.25.mxai')})
  const sr=new WebGpuSuperResolutionStage({device,model:await load('rt4ksr/rt4ksr_x2.mxai')})
  const capture=async name=>{const bitmap=await createImageBitmap(await(await fetch('/frames/'+name)).blob());const frame=new VideoFrame(bitmap,{timestamp:0});bitmap.close();return frame}
  const canvas=(width,height)=>{const c=document.createElement('canvas');c.width=width;c.height=height;return c}
  const gpuCanvas=async frame=>{const read=await readRgba8(frame.texture,frame.width,frame.height),c=canvas(frame.width,frame.height),ctx=c.getContext('2d'),image=ctx.createImageData(frame.width,frame.height);for(let y=0;y<frame.height;y++)for(let x=0;x<frame.width;x++){const p=(y*frame.width+x)*4;for(let channel=0;channel<3;channel++)image.data[p+channel]=Math.round(read(x,y,channel)*255);image.data[p+3]=255}ctx.putImageData(image,0,0);return c}
  const distance=(a,b)=>{const av=a.getContext('2d').getImageData(0,0,a.width,a.height).data,bv=b.getContext('2d').getImageData(0,0,b.width,b.height).data;let sum=0,changed=0;for(let p=0;p<av.length;p+=4){let diff=0;for(let c=0;c<3;c++){const d=Math.abs(av[p+c]-bv[p+c]);sum+=d;diff+=d}if(diff>6)changed++}return{meanAbsolute8bit:sum/(av.length/4*3),changedPixelsOverTwoSteps:changed/(av.length/4)}}
  const results=[],images=[]
  for(const [name,first] of [['occlusion-rotation',90],['hard-cut',149]]){
    const ta=first/30,tb=(first+1)/30,a=await capture(`${name}-1.png`),b=await capture(`${name}-2.png`)
    let mid,enhanced,combined
    try{
      const pa={location:'cpu',frame:a,timestamp:Math.round(ta*1e6)},pb={location:'cpu',frame:b,timestamp:Math.round(tb*1e6)}
      mid=await rife.synthesize(pa,pb,.5,0);enhanced=await sr.process(pa,0);combined=await sr.process(mid,0)
      const ca=canvas(a.displayWidth,a.displayHeight),cb=canvas(b.displayWidth,b.displayHeight)
      ca.getContext('2d').drawImage(a,0,0);cb.getContext('2d').drawImage(b,0,0)
      const blend=canvas(ca.width,ca.height),bc=blend.getContext('2d');bc.drawImage(ca,0,0);bc.globalAlpha=.5;bc.drawImage(cb,0,0);bc.globalAlpha=1
      const cm=await gpuCanvas(mid),cs=await gpuCanvas(enhanced),cc=await gpuCanvas(combined)
      const scaled=canvas(cs.width,cs.height);scaled.getContext('2d').drawImage(ca,0,0,scaled.width,scaled.height)
      const cells=[['Decoded A',ca],['Decoded B',cb],['RIFE 4.25 phase 0.5',cm],['Blend comparison only',blend],['RT4KSR x2',cs],['Browser scale comparison only',scaled],['RIFE + RT4KSR',cc]]
      const sheet=canvas(1280,4*390),ctx=sheet.getContext('2d');ctx.fillStyle='#111';ctx.fillRect(0,0,sheet.width,sheet.height)
      for(let i=0;i<cells.length;i++){const x=i%2*640,y=Math.floor(i/2)*390;ctx.fillStyle='white';ctx.font='18px sans-serif';ctx.fillText(cells[i][0],x+12,y+23);ctx.drawImage(cells[i][1],x,y+30,640,360)}
      images.push({name,data:sheet.toDataURL('image/png')})
      results.push({name,sourceFrameIndices:[first,first+1],decodedMediaTimes:[ta,tb],inputDifference:distance(ca,cb),inputSize:[ca.width,ca.height],rifeVsBlend:distance(cm,blend),srVsBrowserScale:distance(cs,scaled),outputSize:[cc.width,cc.height]})
    }finally{mid?.release();enhanced?.release();combined?.release();a.close();b.close()}
  }
  rife.close();sr.close();device.destroy()
  return{results,images,errors,method:'Exact numbered frames decoded from native-resolution VP8 motion with project-local FFmpeg to PNG, then VideoFrame upload and complete GPU models. Blend/scale only labelled visual comparisons, never in playback. Differences are not ground-truth quality scores.'}
}),{routes:{'/postprocess/':resolve(root,'packages/postprocess/dist'),'/weights/':resolve(root,'packages/postprocess/assets/weights'),'/frames/':frames}})
await mkdir(directory,{recursive:true})
for(const item of report.images)await writeFile(resolve(directory,`${item.name}.png`),Buffer.from(item.data.split(',')[1],'base64'))
delete report.images
await writeFile(resolve(directory,'report.json'),JSON.stringify({sourceFingerprint:fingerprint,models,...report},null,2)+'\n')
console.log(JSON.stringify(report,null,2))
if(report.errors.length||report.results.some(result=>result.inputDifference.meanAbsolute8bit<.1||result.decodedMediaTimes[0]===result.decodedMediaTimes[1]||result.rifeVsBlend.meanAbsolute8bit<.01||result.srVsBrowserScale.meanAbsolute8bit<.01))process.exitCode=1
