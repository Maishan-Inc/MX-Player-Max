import { createWriteStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { createHash } from 'node:crypto'
import { createWindowsChromePaths } from './windows-chrome-paths.mjs'
const root=fileURLToPath(new URL('../..',import.meta.url))
const paths=createWindowsChromePaths(root)
const url='https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.7z'
const file=resolve(paths.downloads,'ffmpeg-ai-essentials.7z')
await mkdir(paths.downloads,{recursive:true})
const response=await fetch(url)
if(!response.ok||!response.body)throw new Error(`Download HTTP ${response.status}`)
console.log(`Downloading ${response.headers.get('content-length')} bytes to ${file}`)
await pipeline(Readable.fromWeb(response.body),createWriteStream(file))
const hash=createHash('sha256').update(await readFile(file)).digest('hex')
const check=await fetch(`${url}.sha256`)
if(!check.ok||(await check.text()).trim().split(/\s/)[0]!==hash)throw new Error('FFmpeg SHA-256 verification failed')
await writeFile(resolve(paths.outputDir,'ffmpeg-ai-download.json'),JSON.stringify({url,file,sha256:hash,date:new Date().toISOString(),purpose:'Local test tool only; not a published SDK binary'},null,2)+'\n')
console.log(`Verified ${file}: ${hash}`)
