import { mkdir, writeFile, access } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertWorkspaceDataPath } from './windows-chrome-paths.mjs'
const root=fileURLToPath(new URL('../..',import.meta.url))
const directory=assertWorkspaceDataPath(root,'tests/media/generated/ai')
const file=resolve(directory,'bbb-trailer.mp4')
await mkdir(directory,{recursive:true})
if(await access(file).then(()=>true,()=>false))throw new Error('Existing sample will not be overwritten')
const url='https://media.w3.org/2010/05/bunny/trailer.mp4'
const response=await fetch(url,{signal:AbortSignal.timeout(120000)})
if(!response.ok)throw new Error(`Movie download failed: ${response.status}`)
const bytes=new Uint8Array(await response.arrayBuffer())
if(bytes.length!==11053871)throw new Error('Unexpected trailer length')
const sha256=createHash('sha256').update(bytes).digest('hex')
await writeFile(file,bytes,{flag:'wx'})
await writeFile(resolve(directory,'bbb-trailer-source.json'),JSON.stringify({url,bytes:bytes.length,sha256,work:'Big Buck Bunny trailer',attribution:'Blender Foundation, 2008',license:'Creative Commons Attribution 3.0',licenseSource:'https://peach.blender.org/about/',downloadedAt:new Date().toISOString(),transformation:'none; original H.264/AAC MP4 from the W3C sample mirror'},null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify({file,sha256,bytes:bytes.length}))
