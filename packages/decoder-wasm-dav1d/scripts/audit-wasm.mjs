import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const root = new URL('../', import.meta.url)
const identity = JSON.parse(await readFile(new URL('wasm/build-identity-v2.json', root), 'utf8'))
const inspection = JSON.parse(await readFile(new URL('wasm/initial-inspection-v2.json', root), 'utf8'))
const manifest = await readFile(new URL('src/manifest.ts', root), 'utf8')
const required = ['mxwf_abi_version', 'mxwf_alloc', 'mxwf_free', 'mxwf_decoder_create', 'mxwf_decoder_decode', 'mxwf_decoder_flush', 'mxwf_decoder_reset', 'mxwf_decoder_receive_frame', 'mxwf_frame_release', 'mxwf_decoder_destroy', 'mxwf_debug_live_frames', 'mxwf_debug_live_bytes']
for (const variant of ['single', 'simd', 'threaded']) {
  const bytes = await readFile(new URL(`wasm/dav1d-av1-v2-${variant}.wasm`, root))
  const digest = createHash('sha256').update(bytes).digest('hex')
  const expected = identity.variants[variant]
  if (digest !== expected.sha256 || bytes.length !== expected.sizeBytes) throw new Error(`${variant}: build identity mismatch`)
  const recorded = inspection.find(record => record.variant === variant)
  if (recorded?.sha256 !== digest || recorded.sizeBytes !== bytes.length) throw new Error(`${variant}: inspection identity mismatch`)
  const module = await WebAssembly.compile(bytes)
  const imports = WebAssembly.Module.imports(module)
  const exports = new Set(WebAssembly.Module.exports(module).map(entry => entry.name))
  for (const name of required) if (!exports.has(name)) throw new Error(`${variant}: missing ${name}`)
  if (variant === 'threaded') {
    if (!imports.some(entry => entry.module === 'env' && entry.name === '__pthread_create_js') || !imports.some(entry => entry.name === 'memory' && entry.kind === 'memory')) throw new Error('threaded pthread/shared-memory imports missing')
    if (/threaded:\s*['"]dav1d/.test(manifest)) throw new Error('threaded must remain excluded from runtime manifest')
  } else {
    if (imports.length !== 0 || !manifest.includes(digest)) throw new Error(`${variant}: runtime contract mismatch`)
    const instance = await WebAssembly.instantiate(module)
    instance.exports._initialize()
    const handle = instance.exports.mxwf_decoder_create(320, 180, 0, 0, 0, 0)
    if (!handle) throw new Error(`${variant}: actual create failed`)
    instance.exports.mxwf_decoder_destroy(handle)
  }
  console.log(`${variant}: ${bytes.length} bytes ${digest}; imports=${imports.length}; runtime=${variant !== 'threaded'}`)
}
const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
if (pkg.files.some(file => /wasm|\.cache/.test(file))) throw new Error('Restricted binaries/build cache must not enter release files')
if (!/status:\s*'restricted'/.test(manifest)) throw new Error('Actual review status must remain restricted')
