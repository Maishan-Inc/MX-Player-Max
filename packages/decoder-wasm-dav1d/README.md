# dav1d AV1 WASM decoder

Dedicated dav1d1.5.4 decoder for AV1 Main8-bit, non-monochrome4:2:0 in MP4/WebM/Matroska. The plugin uses actual WASM decoding and public MXWF VideoFrame output. single/SIMD binaries are technically functional; all AV1 binaries remain **restricted** and are excluded from npm packages while license/patent review is pending.

`createDav1dAv1Registration()` supplies the public SDK factory contract. Core includes this factory by default with its actual restricted review, so normal SDK sessions decline to declare or fetch these assets. Native normal playback and supported WebCodecs frame access remain preferred. An explicit factory cannot bypass review.

```ts
import { createDav1dAv1Registration } from '@mx-player-max/decoder-wasm-dav1d'
import { MXPlayer } from '@mx-player-max/sdk'

const player = new MXPlayer({
  target: document.getElementById('player')!,
  source: { kind: 'file', file },
  intent: 'frame-access',
  wasmBaseUrl: 'https://media.example/sdk/wasm/',
  wasmVideoDecoders: [createDav1dAv1Registration()],
})
await player.ready
```

This example registers the decoder under the production review gate; it does not grant restricted binary release or force WASM. Actual restricted technical fallback is exercised only by the local acceptance harness `tests/browser/av1`, with a separate internal Worker and internal Core dependency injection. `MXPlayerOptions` has no review-disable setting.

The decoder validates full codec/profile/depth/chroma and av1C/configOBUs, packet framing and dimensions. Seek resets the decoder and replays configuration OBUs; EOS drains each output with its original64-bit PTS/duration. Memory is fixed256MiB, frame size limited16Mi pixels, retained MXWF outputs at most16/64MiB. Shared Worker infrastructure handles packet/frame transfer, epoch invalidation and timeout/close. Audio uses a separately verified existing backend; this package decodes no audio.

Current assets use manifest/cache version `dav1d-v1.5.4-mxwf1-main8-v2`. Supported bitstream color labels take priority, followed by container hints; unspecified SDR defaults explicitly to BT709. Known unrepresentable wide-gamut/HDR labels are rejected. Pixel and color labels are tested independently against the current Chrome software reference for the retained Main8 fixtures; this does not establish arbitrary color-space fidelity. Original binaries and failed label reports are retained.

Initial scope excludes10-bit, film grain sequences, scalable layers, HDR preservation and DRM. Actual10-bit/grain negative tests refuse output. Threaded WASM is built/inspected but excluded until real Emscripten host glue works; no dummy import functions stand in for pthreads. Firefox/physical Safari compatibility is independently pending; current Windows Chrome is the active acceptance target.

Build tools and upstream checkout are pinned in project `.release-tmp/tools`. Run commands through the project isolation wrapper:

```powershell
$env:MXP_WEBGPU_CHANNEL = 'chrome'
& 'F:\Kaifa\MX-Player-Max\scripts\quality\windows-chrome.ps1' -TaskCommand @(
  'C:\Users\Administrator\AppData\Local\Programs\Python\Python313\python.exe',
  'packages/decoder-wasm-dav1d/scripts/build-dav1d.py',
  '--output', 'packages/decoder-wasm-dav1d/.cache/new-independent-build'
)
```

The build rejects modified upstream sources, overwrites and output paths outside the project. It records the minimal Meson thread-dependency patch, all commands and hashes. See [asset provenance](wasm/PROVENANCE.md), [build script](scripts/build-dav1d.py) and [technical acceptance](../../docs/development/av1-dav1d-acceptance-2026-11-15.md). `pnpm --filter @mx-player-max/decoder-wasm-dav1d audit:wasm` verifies actual assets without permitting release.

The local SDK/demo acceptance is runnable with the same isolation wrapper and `-TaskCommand @('pnpm', 'test:av1:chrome')`. The driver refuses concurrent headless Chrome, creates a new evidence directory, uses muted headless Chrome/BelowNormal with real PCM, and verifies source identity before/after. Required generated WebM/continuous fixtures and their exact commands are recorded under `tests/media/generated/av1`; fixtures use actual compressed AV1 and never player loop seeks.

For a fresh checkout, [generate-fixtures.py](scripts/generate-fixtures.py) remuxes the existing real AV1 MP4/Matroska source with `--ffmpeg` pointing to a project-local executable, and copies the checked-in odd fixture. It preserves existing outputs. Source/command/tool hashes accompany new generated files. FFmpeg serves only as this fixture tool; it is not the SDK decoder.
