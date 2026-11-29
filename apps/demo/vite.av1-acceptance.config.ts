import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const workspaceRoot = fileURLToPath(new URL('../../', import.meta.url))
const testRoot = fileURLToPath(new URL('../../tests/browser/av1/', import.meta.url))
const publicEntry = (name: string): string => fileURLToPath(new URL(`../../packages/${name}/src/index.ts`, import.meta.url))

// This server exists only for local browser acceptance. Its allowlist never enters Demo public,
// Browser release, npm packages, Pages or Docker assets.
const assets = new Map<string, { path: string; type: string }>([
  ['/fixture/av1-mp4-audio.mp4', { path: fileURLToPath(new URL('../../tests/media/fixtures/mp4-av1-main-8bit-aac.mp4', import.meta.url)), type: 'video/mp4' }],
  ['/fixture/av1-mp4.mp4', { path: fileURLToPath(new URL('../../tests/media/generated/av1/av1-main8-video-only.mp4', import.meta.url)), type: 'video/mp4' }],
  ['/fixture/av1-webm-audio.webm', { path: fileURLToPath(new URL('../../tests/media/generated/av1/av1-main8-opus.webm', import.meta.url)), type: 'video/webm' }],
  ['/fixture/av1-webm.webm', { path: fileURLToPath(new URL('../../tests/media/generated/av1/av1-main8-video-only.webm', import.meta.url)), type: 'video/webm' }],
  ['/fixture/av1-odd.webm', { path: fileURLToPath(new URL('../../tests/media/generated/av1/av1-main8-641x359.webm', import.meta.url)), type: 'video/webm' }],
  ['/fixture/av1-continuous.webm', { path: fileURLToPath(new URL('../../tests/media/generated/av1/av1-main8-opus-continuous-40s.webm', import.meta.url)), type: 'video/webm' }],
  ['/wasm/dav1d-av1-v2-single.wasm', { path: fileURLToPath(new URL('../../packages/decoder-wasm-dav1d/wasm/dav1d-av1-v2-single.wasm', import.meta.url)), type: 'application/wasm' }],
  ['/wasm/dav1d-av1-v2-simd.wasm', { path: fileURLToPath(new URL('../../packages/decoder-wasm-dav1d/wasm/dav1d-av1-v2-simd.wasm', import.meta.url)), type: 'application/wasm' }],
])

function serveRestrictedAcceptanceAssets(): Plugin {
  return {
    name: 'mxp-local-av1-acceptance-assets',
    configureServer(server): void {
      server.middlewares.use((request, response, next) => {
        if (request.method !== 'GET' || request.url === undefined) { next(); return }
        const url = new URL(request.url, 'http://localhost')
        if (url.searchParams.get('isolated') === '1') {
          response.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
          response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
        }
        if (/\.(?:ts|js)$/.test(url.pathname)) {
          response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
          response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        }
        const asset = assets.get(url.pathname)
        if (asset === undefined) { next(); return }
        try {
          const bytes = readFileSync(asset.path)
          response.writeHead(200, {
            'Content-Type': asset.type,
            'Content-Length': String(bytes.byteLength),
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          })
          response.end(bytes)
        } catch {
          response.writeHead(404)
          response.end()
        }
      })
    },
  }
}

export default defineConfig({
  root: testRoot,
  resolve: {
    alias: {
      '@mx-player-max/types': publicEntry('types'),
      '@mx-player-max/core': publicEntry('core'),
      '@mx-player-max/sdk': publicEntry('sdk'),
      '@mx-player-max/audio': publicEntry('audio'),
      '@mx-player-max/decoder-webcodecs': publicEntry('decoder-webcodecs'),
      '@mx-player-max/platform': publicEntry('platform'),
      '@mx-player-max/postprocess': publicEntry('postprocess'),
      '@mx-player-max/renderers': publicEntry('renderers'),
      '@mx-player-max/strategy': publicEntry('strategy'),
      '@mx-player-max/subtitles': publicEntry('subtitles'),
      '@mx-player-max/capabilities': publicEntry('capabilities'),
      '@mx-player-max/demux': publicEntry('demux'),
      '@mx-player-max/decoder-wasm': publicEntry('decoder-wasm'),
      '@mx-player-max/decoder-worker': publicEntry('decoder-worker'),
      '@mx-player-max/decoder-wasm-vpx': publicEntry('decoder-wasm-vpx'),
      '@mx-player-max/decoder-wasm-dav1d': publicEntry('decoder-wasm-dav1d'),
    },
  },
  plugins: [serveRestrictedAcceptanceAssets()],
  server: { fs: { allow: [workspaceRoot], deny: ['**/*.wasm', '**/tests/fixtures/*.webm'] } },
})
