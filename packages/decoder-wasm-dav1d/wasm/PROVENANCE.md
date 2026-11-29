# dav1d AV1 Main8 MXWF assets

Restricted technical artifacts; no approval for public binary distribution.

- Upstream: dav1d1.5.4, commit `54706fc6bc0cdecab7e9593974a4039cc038fca7`, https://code.videolan.org/videolan/dav1d/.
- Source license: BSD-2-Clause; original notice preserved in `third_party/dav1d/COPYING`. This source license does not establish patent clearance; project license/patent review is pending.
- Toolchain: Emscripten4.0.15 (emsdk release `b412b6307e541b93dd93f01b61181e15c17302ec`; emcc reports compiler git `09f52557f0d48b65b8c724853ed8f4e8bf80e669`), Meson1.7.2, Ninja1.11.1.3, Python3.13 read from installed tool. All new tools/builds/cache are project-local.
- Build: `scripts/build-dav1d.py`; static library, asm/tools/tests/examples/docs/logging disabled, bitdepths=8. `-O3`, `STANDALONE_WASM=1`, `FILESYSTEM=0`, `ALLOW_MEMORY_GROWTH=0`, fixed256MiB, emmalloc, 5MiB stack. SIMD uses `-msimd128`; threaded uses `-pthread`, n_threads=2. single/SIMD n_threads=1, max_frame_delay=1. All inloop filters and strict compliance retained.
- Patch: copied upstream Meson substitutes empty thread dependency only for Emscripten without `__EMSCRIPTEN_PTHREADS__`; real pthread variant retains dependency. No codec algorithm patch. Source/wrapper/patch hashes and exact link commands: `build-identity.json`.
- Imports/exports and actual initialization: `initial-inspection.json`. single/SIMD zero imports, actual decoder create/destroy succeeds. Threaded has14 imports including shared `env.memory` and `__pthread_create_js`; no working host glue, excluded from runtime manifest and packages.
- Runtime scope: Main8-bit420, single spatial/temporal layer, sized low-overhead OBUs. Output is actual dav1d decoded I420 with per-picture64-bit metadata through public MXWF1. No 10-bit/film grain/HDR preservation claims. Film grain sequences are explicitly rejected, rather than silently omitting synthesis.

| Variant | bytes | SHA-256 |
|---|---:|---|
|single|425978|`dd0284db79c8bdd0dad7f27a747247c5347f4bdd7898467e3ce63a1f7d10728a`|
|simd|469035|`d2fe4d465dc2a21b85dde67a3b9b50b930e588d1e45231105eb1df04b47bd50b`|
|threaded, excluded|440007|`3bef7bf9647c8cb1db03c2a709508e9d5cb13c0b2fdefab0530b71304d04dbe0`|

Independent build directories on this machine produced identical single/SIMD binaries; `.cache/repro-attempt2/build-identity.json` and project `.release-tmp/chrome-windows/dav1d-repro-attempt2.log` retain the second build. Independent-machine clean-room qualification and legal review remain pending. `audit:wasm` verifies hashes, bounds, required exports, actual initialization, runtime exclusion and package files. This package distributes no WASM binary while restricted.

## Current versioned assets: main8-v2

The original assets above and their identity/inspection are retained. A separate color metadata gate found missing primaries/transfer labels despite zero pixel mismatch. Version2 uses bitstream color first, supported container hints next, then an explicit BT709 default for unspecified SDR, matching the current Chrome software reference for the retained fixtures. Known unrepresentable color/HDR metadata is rejected. Range still follows the bitstream. This does not establish HDR or arbitrary color-space fidelity.

| Current variant | bytes | SHA-256 |
|---|---:|---|
|single|426109|`74048b16ee1d7be7dbaeb1a0280054d9e9cae1e131d3c83b71186939cd71b861`|
|simd|469166|`878e7ce8ab194f6a2faadcc758a92e7d26b62af8fbf63672823335230d39286e`|
|threaded, excluded|440094|`de8c791671ad5286873b5c09c034df9594a7fc2d89956acf1bf8244e1a7497ce`|

Files are `dav1d-av1-v2-{variant}.wasm`. Exact commands/wrapper hash: `build-identity-v2.json`; imports/exports: `initial-inspection-v2.json`. Independent directory `.cache/repro-v2-attempt1` produces the same single/SIMD hashes. The v2 compiler settings and minimal Meson patch are unchanged from above.
