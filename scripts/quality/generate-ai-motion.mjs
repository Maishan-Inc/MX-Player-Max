import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withWebGpuPage } from './webgpu-harness.mjs'
import { createWindowsChromePaths } from './windows-chrome-paths.mjs'
const root=fileURLToPath(new URL('../..',import.meta.url))
const paths=createWindowsChromePaths(root)
const directory=resolve(root,'tests/media/generated/ai')
await mkdir(directory,{recursive:true})
const ffmpeg=resolve(root,'.release-tmp/chrome-windows/tools/ffmpeg.exe')
const seed=resolve(root,'tests/media/fixtures/webm-vp8-p0-8bit-opus.webm')
const clips=process.env.MXP_AI_MEDIA_SIZES?.split(',').map(v=>v.split('x').map(Number)) ?? [[640,360,24],[1280,720,30],[1280,720,24],[1920,1080,30],[641,359,24]]
const duration=20
const manifest=[]
await withWebGpuPage(async page=>{
  let stream
  await page.exposeFunction('sendAiJpeg',async data=>{
    const buffer=Buffer.from(data.slice(data.indexOf(',')+1),'base64')
    if(!stream.write(buffer))await once(stream,'drain')
  })
  for(const [width,height,fps] of clips){
    const file=resolve(directory,`motion-${width}x${height}-${fps}.webm`)
    let log=''
    const args=['-hide_banner','-loglevel','error','-n','-r',String(fps),'-f','image2pipe','-c:v','mjpeg','-i','pipe:0','-stream_loop','-1','-i',seed,'-map','0:v:0','-map','1:a:0','-c:v','libvpx','-deadline','realtime','-cpu-used','6','-threads','2','-b:v','1500k','-g',String(fps*2),'-c:a','copy','-t',String(duration),file]
    const child=spawn(ffmpeg,args,{cwd:root,env:paths.environment,windowsHide:true,stdio:['pipe','ignore','pipe']})
    stream=child.stdin
    child.stderr.on('data',d=>{log+=d})
    const completed=once(child,'exit')
    console.log(`Encoding native moving scene ${width}x${height} @ ${fps} FPS, ${duration}s with actual copied Opus audio`)
    await page.evaluate(async ({width,height,fps,duration})=>{
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
      const ctx=canvas.getContext('2d')
      for(let i=0;i<fps*duration;i++){
        const t=i/fps,unit=Math.min(width,height)/10
        ctx.fillStyle=t%10<5?'#1f3650':'#40251d';ctx.fillRect(0,0,width,height)
        ctx.lineWidth=Math.max(1,width/1280);ctx.strokeStyle='#8997a4'
        for(let x=0;x<width;x+=unit){ctx.beginPath();ctx.moveTo(x+(t*unit)%unit,0);ctx.lineTo(x+(t*unit)%unit,height);ctx.stroke()}
        for(let y=0;y<height;y+=unit){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke()}
        ctx.fillStyle='#f6b83b';ctx.beginPath();ctx.arc(width*(0.15+0.7*(0.5+0.5*Math.sin(t))),height/2,unit,0,Math.PI*2);ctx.fill()
        ctx.fillStyle='#152329';ctx.fillRect(width*.45,height*.25,width*.12,height*.5)
        ctx.save();ctx.translate(width*.75,height*.35);ctx.rotate(t);ctx.fillStyle='#eef7fa';ctx.fillRect(-unit,-unit,unit*2,unit*2);ctx.restore()
        ctx.font=`${Math.round(unit*.55)}px sans-serif`;ctx.fillStyle='white';ctx.fillText(`MX AI motion | ${width}x${height} | ${fps} FPS | ${i}`,unit,height-unit)
        await window.sendAiJpeg(canvas.toDataURL('image/jpeg',.92))
      }
    },{width,height,fps,duration})
    stream.end()
    const [code]=await completed
    if(code!==0)throw new Error(log)
    const sha256=createHash('sha256').update(await readFile(file)).digest('hex')
    manifest.push({file:file.slice(root.length+1).replaceAll('\\','/'),width,height,fps,durationSeconds:duration,sha256,source:'Deterministic native-resolution Canvas motion (camera pan grid, moving edges, occlusion, rotation, hard cuts); JPEG image2pipe to VP8 at explicit timestamps; Opus copied from repository fixture. Generated locally, no source image scaling.',command:args})
    console.log(`Saved ${file}: ${sha256}`)
  }
})
await writeFile(resolve(directory,`manifest-${Date.now()}.json`),JSON.stringify({generatedAt:new Date().toISOString(),clips:manifest},null,2)+'\n')
