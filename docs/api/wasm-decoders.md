# WASM 视频解码插件与候选回退

`MXPlayerOptions.wasmBaseUrl` 显式指定自托管资产根目录。`wasmVideoDecoders` 可传入公共 `WasmVideoDecoderRegistration[]` 替换内置注册表；不配置根目录时不声明或初始化 WASM。注册的 `declare(track)`/`configuration(track)` 只校验媒体合同，不加载资产或探测线程能力；`create(context)` 只在最终进入该候选、能力探测完成后调用。

```ts
import { MXPlayer } from '@mx-player-max/sdk'
import { createLibvpxVp8Registration, createLibvpxVp9Registration } from '@mx-player-max/decoder-wasm-vpx'
import { createDav1dAv1Registration } from '@mx-player-max/decoder-wasm-dav1d'

const player = new MXPlayer({
  target: '#player', source: { kind: 'file', file },
  intent: 'frame-access', wasmBaseUrl: 'https://your-host.example/wasm/',
  wasmVideoDecoders: [createLibvpxVp8Registration(), createLibvpxVp9Registration(), createDav1dAv1Registration()],
})
await player.ready
await player.play()
```

正常 SDK 仅让实际 `review === 'approved'` 的注册进入生产候选。当前 VP8 已批准，VP9 和 dav1d AV1 仍为 restricted；上例在 VP9/AV1 媒体上使用实际验证可用的 WebCodecs，不能因此下载或启用 restricted WASM。只添加工厂不会改变审批记录。没有其他可用候选时返回 `STRATEGY_NO_VIABLE_BACKEND`；初始化候选全部失败时返回 `STRATEGY_ALL_CANDIDATES_FAILED`，`failures[]` 和 `decisionTrace.attempts[]` 保留各次稳定错误码。

普通播放优先 Native；帧处理（包括 AI）优先通过 `VideoDecoder.isConfigSupported` 验证的 WebCodecs，专用 WASM 视频作为后备。Core 使用共同候选控制器，失败候选先关闭，其事件不提交、旧 epoch 的帧由控制面关闭。浏览器名称不直接选择后端。

带音轨的 WASM 视频候选使用既有 WebCodecs 音频后端。策略独立要求实际 `AudioDecoder` 支持、配置及 SDK codec/声道范围；`backend.audioBackend: 'webcodecs'` 和 `audio-backend:webcodecs` 明确标记混合组合，WASM 声明的 `supportsAudio` 仍为 false。AAC/Opus/MP3 的现有范围及一/双声道限制不变。实际 PCM、AudioWorklet 与音频主时钟仍负责音视频同步；无音轨才使用媒体墙钟。

仅进入 WASM 时检查 SIMD、Threads、SAB、隔离与 Worker 能力。真实 threaded 初始化失败按 Manager 的顺序尝试 SIMD/single；缺 Emscripten pthread host glue 不能标记线程解码可用。资产依然按需加载、版本化缓存及 SHA-256 校验，损坏资产不跳过审查或完整性检查。

VP9 工厂校验 demux 的完整 `vp09.PP.LL.DD`、profile、位深与 4:2:0 一致性，内部技术验证覆盖 profile 0/I4208 和 profile 2/I420P10。10-bit 像素输出与 HDR 保真是独立结论；当前没有新增 HDR 承诺。

dav1d AV1 工厂校验完整 `av01.0.LLM.08`、Main profile、8-bit/420、av1C和有界configOBUs。初批为非单色单层Main8；实际WASM single/SIMD输出I420、保持每张画面的64位PTS/duration，Seek重送Sequence Header配置，EOS逐张drain。10-bit、film grain、scalable层与HDR保真没有支持声明；实际10-bit/grain负面样本被明确拒绝。threaded构建因缺host glue而从运行时声明排除。固定256MiB内存、最多16张/64MiB保留输出，详见[AV1技术验收](../development/av1-dav1d-acceptance-2026-11-15.md)与[包README](../../packages/decoder-wasm-dav1d/README.md)。

`tests/browser/vp9` 是明确隔离的本地技术工装：通过 Core 的依赖注入审查门禁及单独 Worker 允许 restricted 资产测试，保持原 manifest 状态。该工装及 restricted 资产不进入正常 demo/public、npm、Pages 或 Docker。正常 SDK 不提供关闭审查的播放器选项。

`tests/browser/av1`使用相同隔离边界，实际覆盖MP4/AAC、WebM/Opus、无音轨、奇数641×359、Native/WebCodecs与初始化原子回退；像素参考使用当前Chrome软件VideoDecoder逐帧完整可见平面。AV1资产不加入普通demo发布目录。

Windows 当前安装 Chrome 的静音后台入口：

```powershell
$env:MXP_WEBGPU_CHANNEL = 'chrome'
& 'F:\Kaifa\MX-Player-Max\scripts\quality\windows-chrome.ps1' -TaskCommand @('pnpm', 'test:chrome', '--suite=vp9')
```

它使用项目内 profile/cache、headless、真实 PCM 和串行浏览器测试。headless canvas 提交与 AudioContext 时钟不等于物理屏幕或扬声器测量。技术、性能与发布状态见 [本轮任务](../development/rife-vp9-av1-tasks-2026-11-15.md)；Firefox/latest-1、物理 Safari、HDR、clean-room 构建及发布法律审查分别保留未完成状态。
