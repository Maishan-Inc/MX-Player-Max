import type { WasmDecoderManifest } from '@mx-player-max/decoder-wasm'

/** Pthread build is retained as evidence, excluded until real host glue works. */
export const dav1dAv1Manifest: WasmDecoderManifest = Object.freeze({
  codec: 'av1', version: 'dav1d-v1.5.4-mxwf1-main8-v2',
  variants: Object.freeze({ single: 'dav1d-av1-v2-single.wasm', simd: 'dav1d-av1-v2-simd.wasm' }),
  sha256: Object.freeze({ single: '74048b16ee1d7be7dbaeb1a0280054d9e9cae1e131d3c83b71186939cd71b861', simd: '878e7ce8ab194f6a2faadcc758a92e7d26b62af8fbf63672823335230d39286e' }),
  sizeBytes: Object.freeze({ single: 426_109, simd: 469_166 }),
  supportsVideo: true, supportsAudio: false, profiles: Object.freeze(['0']),
  pixelFormats: Object.freeze(['I420']), bitDepths: Object.freeze([8] as const),
  license: 'BSD-2-Clause', upstream: 'https://code.videolan.org/videolan/dav1d/-/tree/54706fc6bc0cdecab7e9593974a4039cc038fca7',
  compiler: 'Emscripten 4.0.15 (emsdk b412b6307e541b93dd93f01b61181e15c17302ec)',
  buildFlags: 'Main 8-bit only; asm/tools/tests/docs disabled; -O3; single n_threads=1; SIMD -msimd128; fixed 256 MiB memory; max 16 queued frames/64 MiB; all inloop filters; strict compliance; recorded Emscripten single-thread Meson dependency patch',
  patentRisk: 'AV1 implementation; BSD source license does not establish patent clearance. Independent project license and patent review pending.',
  review: Object.freeze({ status: 'restricted', notes: 'Technical acceptance only. No binary release before license/patent review and reproducibility qualification. Threaded build requires missing Emscripten host glue and is excluded. Film grain, 10-bit and HDR preservation are not supported claims.' }),
})
