import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const execute=promisify(execFile)
/** Device-wide counters include other applications; they are not SDK-only VRAM. */
export async function observeGpuTelemetry(environment) {
  const samples=[]
  let reason=null, pending=Promise.resolve(),busy=false
  const sample=async()=>{
    if(busy||reason)return
    busy=true
    try {
      const {stdout}=await execute('nvidia-smi',['--query-gpu=timestamp,utilization.gpu,memory.used,power.draw,temperature.gpu,clocks.sm','--format=csv,noheader,nounits'],{windowsHide:true,env:environment,timeout:5000})
      const values=stdout.trim().split(',').map(v=>v.trim())
      samples.push({at:Date.now(),timestamp:values[0],utilizationPercent:Number(values[1]),deviceMemoryMiB:Number(values[2]),powerWatts:Number(values[3]),temperatureC:Number(values[4]),smClockMHz:Number(values[5])})
    } catch(error) {reason=error instanceof Error?error.message:'nvidia-smi is unavailable'}
    finally {busy=false}
  }
  await sample()
  const timer=reason?null:setInterval(()=>{if(!busy)pending=sample()},5000)
  return {async stop(){if(timer)clearInterval(timer);await pending;return{samples,reason,method:'nvidia-smi, device-wide utilization/memory/power/temperature/clock every five seconds; includes concurrent user GPU workloads'}}}
}
