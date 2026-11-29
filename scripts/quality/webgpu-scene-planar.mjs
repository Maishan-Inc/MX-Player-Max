import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { sourceFingerprint } from './source-fingerprint.mjs'
import { reserveProfileOutput } from './ai-profile-support.mjs'
const output=process.argv.find(a=>a.startsWith('--output='))?.slice(9)??`docs/development/evidence/rife-vp9-av1-2026-11-15/scene-planar-gpu-${Date.now()}.json`
const reservation=await reserveProfileOutput(resolve('.'),resolve(output)),source=await sourceFingerprint(resolve('.'))
const media='.release-tmp/chrome-windows/scene-cpu-vp8-probe.ivf',sha=async file=>createHash('sha256').update(await readFile(file)).digest('hex')
let report
try{report=await withWebGpuPage(page=>page.evaluate(async()=>{
  const {PlanarSceneCutDetector,GpuSceneCutDetector,samplePlanarScene,parseMxai,WebGpuInterpolationStage,AiPipeline}=await import('/postprocess/index')
  const {motionTruth}=await import('/fixtures/analytic-motion.mjs')
  const adapter=await navigator.gpu.requestAdapter();if(!adapter||adapter.info.isFallbackAdapter)throw new Error('Physical GPU required')
  const device=await adapter.requestDevice(),errors=[];device.addEventListener('uncapturederror',e=>errors.push(e.error.message))
  const cpu=new PlanarSceneCutDetector(),gpu=new GpuSceneCutDetector(device),samples=[],cases=[],colorSpace={matrix:'bt709',primaries:'bt709',transfer:'bt709',fullRange:false}
  const upload=frame=>{const texture=device.createTexture({size:[frame.displayWidth,frame.displayHeight],format:'rgba8unorm',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.COPY_SRC|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT});device.queue.copyExternalImageToTexture({source:frame},{texture},[frame.displayWidth,frame.displayHeight]);return{texture,width:frame.displayWidth,height:frame.displayHeight}}
  const read=async input=>{const stride=Math.ceil(input.width*4/256)*256,buffer=device.createBuffer({size:stride*input.height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});try{const encoder=device.createCommandEncoder();encoder.copyTextureToBuffer({texture:input.texture},{buffer,bytesPerRow:stride},[input.width,input.height]);device.queue.submit([encoder.finish()]);await buffer.mapAsync(GPUMapMode.READ);const data=new Uint8Array(buffer.getMappedRange()),out=new Uint8Array(input.width*input.height*4);for(let y=0;y<input.height;y++)out.set(data.subarray(y*stride,y*stride+input.width*4),y*input.width*4);return out}finally{if(buffer.mapState==='mapped')buffer.unmap();buffer.destroy()}}
  const compareSamples=async frame=>{const options={rect:{x:0,y:0,width:frame.codedWidth,height:frame.codedHeight}},data=new Uint8Array(frame.allocationSize(options)),layout=await frame.copyTo(data,options),r=frame.visibleRect
    const sparse=samplePlanarScene({data,width:frame.codedWidth,height:frame.codedHeight,visible:{x:r.x,y:r.y,width:r.width,height:r.height},fullRange:frame.colorSpace.fullRange,layout}),texture=upload(frame)
    try{const pixels=await read(texture);let maximum=0,sum=0;for(let y=0;y<18;y++)for(let x=0;x<32;x++){const at=(Math.floor((y+.5)*texture.height/18)*texture.width+Math.floor((x+.5)*texture.width/32))*4;for(let c=0;c<3;c++){const delta=Math.abs(Math.round(sparse[(y*32+x)*3+c]*255)-pixels[at+c]);maximum=Math.max(maximum,delta);sum+=delta}}return{maxError8bit:maximum,meanError8bit:sum/1728}}finally{texture.texture.destroy()}}
  let previous=null,previousTexture=null,complete,reject,index=0
  const decoder=new VideoDecoder({error:e=>reject?.(e),output:frame=>{void(async()=>{try{const pixels=await compareSamples(frame);let metrics=null,wallMs=null
    if(previous){const started=performance.now(),observed=await cpu.detect({frame:previous,timestamp:previous.timestamp},{frame,timestamp:frame.timestamp},0);wallMs=performance.now()-started;const texture=upload(frame);try{const reference=await gpu.detect(previousTexture,texture,0);metrics={reference,observed,cutAgreement:reference.cut===observed.cut}}finally{previousTexture.texture.destroy();previousTexture=texture}previous.close()}
    else previousTexture=upload(frame)
    samples.push({index,pixels,metrics,wallMs,format:frame.format,color:frame.colorSpace.toJSON(),passed:pixels.maxError8bit<=1&&(!metrics||metrics.cutAgreement)});index++;previous=frame;complete()
  }catch(e){frame.close();reject(e)}})()}})
  try{
    const bytes=new Uint8Array(await(await fetch('/probe/scene-cpu-vp8-probe.ivf')).arrayBuffer()),view=new DataView(bytes.buffer),width=view.getUint16(12,true),height=view.getUint16(14,true),rate=view.getUint32(16,true),scale=view.getUint32(20,true)
    const support=await VideoDecoder.isConfigSupported({codec:'vp8',codedWidth:width,codedHeight:height});if(!support.supported)throw new Error('VP8 required');decoder.configure(support.config)
    let offset=32;while(offset<bytes.length){const size=view.getUint32(offset,true),timestamp=Number(view.getBigUint64(offset+4,true))*scale/rate*1e6;offset+=12;const done=new Promise((res,rej)=>{complete=res;reject=rej});decoder.decode(new EncodedVideoChunk({type:(bytes[offset]&1)===0?'key':'delta',timestamp,data:bytes.subarray(offset,offset+size)}));offset+=size;await done}await decoder.flush()
    previous?.close();previous=null;previousTexture?.texture.destroy();previousTexture=null
    const model=parseMxai(new Uint8Array(await(await fetch('/weights/rife/rife_v4.25.mxai')).arrayBuffer())),raw=new WebGpuInterpolationStage({device,model,sceneCutProtection:'off'}),guarded=new WebGpuInterpolationStage({device,model,sceneCutDetection:'planar-preferred'})
    let a,b,epoch=0;const pipeline=new AiPipeline({upstream:{epoch:0,endOfStream:true,peekAt:()=>a,peekNext:()=>b},interpolation:guarded,allowDegradation:false})
    const planarFrame=(rgba,width,height,timestamp,variant)=>{const cropX=variant==='crop'?2:0,cropY=variant==='crop'?4:0,fullRange=variant==='full',cw=Math.ceil((width+cropX)/2)*2,ch=Math.ceil((height+cropY)/2)*2,ySize=cw*ch,cSize=cw*ch/4,data=new Uint8Array(ySize+cSize*2);data.fill(128,ySize)
      const rgbAt=(x,y)=>{const at=(Math.max(0,Math.min(height-1,y-cropY))*width+Math.max(0,Math.min(width-1,x-cropX)))*4;return[rgba[at]/255,rgba[at+1]/255,rgba[at+2]/255]}
      for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){const rgb=rgbAt(x,y),yy=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];data[y*cw+x]=Math.round((fullRange?0:16)+(fullRange?255:219)*yy)}
      for(let y=0;y<ch;y+=2)for(let x=0;x<cw;x+=2){let u=0,v=0;for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){const rgb=rgbAt(x+dx,y+dy),yy=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];u+=(rgb[2]-yy)/(2*(1-.0722));v+=(rgb[0]-yy)/(2*(1-.2126))}const at=y/2*cw/2+x/2;data[ySize+at]=Math.round(128+(fullRange?255:224)*u/4);data[ySize+cSize+at]=Math.round(128+(fullRange?255:224)*v/4)}
      return{location:'cpu',timestamp,frame:new VideoFrame(data,{format:'I420',codedWidth:cw,codedHeight:ch,visibleRect:{x:cropX,y:cropY,width,height},displayWidth:width,displayHeight:height,timestamp,colorSpace:{...colorSpace,fullRange},layout:[{offset:0,stride:cw},{offset:ySize,stride:cw/2},{offset:ySize+cSize,stride:cw/2}]})}}
    try{for(const [width,height] of [[65,67],[1280,720]])for(const name of ['gray-cut','clipped-flash','fast-pan','occlusion-reveal'])for(const variant of ['limited','full','crop']){
      const truth=motionTruth(name,width,height);a=planarFrame(truth.a,width,height,0,variant);b=planarFrame(truth.b,width,height,33334,variant);pipeline.reset(++epoch);pipeline.resume();raw.reset(epoch)
      const before=pipeline.diagnostics,reference=await raw.synthesize(a,b,.5,epoch);let output
      try{await pipeline.frameAt(0,epoch);output=await pipeline.frameAt(16667,epoch);if(!output)throw new Error('Missing planar result');const pixels=await compareSamples(a.frame),generated=pipeline.diagnostics.interpolatedFrames-before.interpolatedFrames
        let outputError=null;if(!truth.cut){const rp=await read(reference),op=await read(output);outputError=Math.max(...[0]);for(let i=0;i<rp.length;i++)outputError=Math.max(outputError,Math.abs(rp[i]-op[i]))}
        cases.push({name,variant,size:[width,height],pixels,generated,outputError,sceneCut:pipeline.diagnostics.sceneCut,passed:pixels.maxError8bit<=1&&pipeline.diagnostics.sceneCut.samplingBackend==='planar'&&pipeline.diagnostics.sceneCut.planarFallbacks===0&&(truth.cut?output===a&&generated===0:generated===1&&outputError===0)})
      }finally{if(output?.location==='gpu')output.release();reference.release();a.frame.close();b.frame.close()}
    }}finally{pipeline.close();raw.close()}
    return{samples,cases,errors,method:'Actual VP8 I420 frames plus independently generated BT709 I420 odd/native720p truth cases. Fixed new I420 sample pixel bound1LSB against the same full-resolution GPU upload used by RIFE; actual source cut agreement, original full-model off/on equality/counts and zero planar fallback required. Pixel measurements do not relax any existing f32 model threshold; only sparse detection uses this path.'}
  }finally{decoder.close();previous?.close();previousTexture?.texture.destroy();cpu.close();gpu.close();device.destroy()}
}),{routes:{'/postprocess/':resolve('packages/postprocess/dist'),'/probe/':resolve('.release-tmp/chrome-windows'),'/fixtures/':resolve('packages/postprocess/tests/fixtures'),'/weights/':resolve('packages/postprocess/assets/weights')}})}catch(error){report={error:String(error)}}
const sourceAtEnd=await sourceFingerprint(resolve('.')),passed=source===sourceAtEnd&&report.samples?.length>=100&&report.samples.every(v=>v.passed)&&report.cases?.every(v=>v.passed)&&report.errors?.length===0
await reservation.finish({source,sourceAtEnd,mediaHash:await sha(media),modelHash:await sha('packages/postprocess/assets/weights/rife/rife_v4.25.mxai'),...report,passed})
console.log(JSON.stringify({output,passed,error:report.error,sampleFailures:report.samples?.filter(v=>!v.passed),caseFailures:report.cases?.filter(v=>!v.passed),errors:report.errors},null,2));if(!passed)process.exitCode=1
