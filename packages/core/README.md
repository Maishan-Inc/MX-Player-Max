# @mx-player-max/core

共享 Worklet 以当前 epoch 的真实 PCM 消费进度通知音频补充。视频硬容量阻塞同一个压缩包期间，Core 在实际消费帧数增长且音频低于补充水位时重新允许一次有界 Demux 前读；无真实消费的容量通知不会反复扫描。后续音频仍保持轨道顺序，持有压缩包合计不超过原 65,536 个/32 MiB，视频帧与解码深度、2 秒 PCM、500 ms 低水位和 150 ms 启动限制不变。此修复有失败先行回归，真实媒体流畅性与零欠载须由新源码独立验证。

Current-epoch MessagePort sample progress permits handing off compatible PCM already in the bounded holdback in groups of at most60ms. This adds no waiting buffer; legacy Worklets without the handshake retain individual blocks and SAB retains its ring. Complete ACKs free slots separately from actual consumed-sample clock updates. Startup150ms, eight pending messages,500ms low water,2s total PCM and50ms video lateness remain unchanged. A controlled220ms main-thread pause demonstrated additional handed-off PCM coverage; natural short tests and final-revision long qualification remain separate evidence.

WASM 视频组合通过公共注册合同接入，配置 `wasmVideoDecoders` 可替换内置 codec 工厂；Core 只组合合同，不写 Codec 解码实现。生产仅声明实际 approved 的资产，restricted VP9 在独立内部工装中验证同一原子候选控制器。视频 WASM 可配实际验证的既有 WebCodecs 音频，声明不伪报 WASM 音频；线程能力仅在进入 WASM 候选后探测。详见 [WASM API](../../docs/api/wasm-decoders.md)。

Custom播放的decoder EOF与真正的音视频输出ended分别处理：压缩输入结束后，已缓存的视频/PCM仍可暂停恢复。音频flush及holdback完成后有序通知Worklet正常EOF；PCM耗尽而视频尚有尾段时，由同一AudioContext计时，不增加实际PCM消费计数。Seek/reset清除终止状态和旧epoch，最新Chrome的隔离/非隔离真实电影末尾回归见本轮任务记录。

真实 RT4KSR/RIFE 的配置、`setAiPostProcess()`、输出节奏与诊断见 [AI API](../../docs/api/ai-postprocess.md)。AI使用一张保留输出加一次预取，只有一个read promise，最多两张GPU模型输出在途；呈现和释放前等待真实completion，完成后重新读取音频主时钟、epoch并检查原50ms迟到阈值。开关切换先暂停，等待两张输出及晚到句柄的GPU完成，再重新校准。异步拒绝回退普通播放并报告一次稳定错误；旧epoch和failed管线不新增增强计数。等待 RIFE 后继帧时仍归还过期解码帧，防止满队列阻塞音频与视频补给。

AI阶段实际启用时，呈现循环以可取消的4ms媒体时钟唤醒与rAF竞速，避免回调频率降低时限制待呈现帧的提交。两种回调共享一次tick及取消版本；暂停、关闭、Seek/reset仍丢弃旧epoch，保持原音频主时钟、50ms迟到阈值、单个在途read与保留帧。阶段关闭后停止额外唤醒。该修复不改变模型、输入尺寸、预算或实际呈现计数，音频欠载和长期性能仍独立验收。

在AI持续读取模式中，预取完成后若返回空时隙，循环释放该已完成的read；下一次唤醒按当前媒体时钟重新读取。完成回调同时验证read身份、generation和是否已有tick等待，保持暂停、重启与关闭时的所有权。独立回归证明旧空结果会多耗一次唤醒；实际FPS与长期收益以同修订真实播放报告为准。

媒体引擎生命周期、后端组合和统一事件边界。核心包不包含 UI，不直接绑定 React/Vue，也不内置具体 Codec。

## Phase 3 NativeMediaPipeline

`createMediaEngine()` 先复用 `@mx-player-max/demux` 的 RangeLoader 与 ContainerAdapter 读取有限 Probe，再调用 `@mx-player-max/capabilities` 和既有 `@mx-player-max/strategy`。Strategy 一次返回完整排序，Core 为每个候选创建独立 attempt scope；只有完成初始化的候选才提交 selection、事件和公共统计。

```ts
const engine = createMediaEngine()
await engine.load({
  target: '#player',
  source: { kind: 'file', file },
  native: { preload: 'metadata', playsInline: true },
})
await engine.play()
await engine.seek(30_000_000) // Micros: 30 seconds
```

远程源必须是 HTTP(S)，并由源站提供 CORS 与 Range。远程 URL 直接赋给 `<video>`，默认 `crossOrigin="anonymous"`、`preload="metadata"`、`playsInline=true`；`SourceDescriptor.headers` 无法由 HTMLVideo 发送，因此 Native attempt 记录 `NATIVE_CUSTOM_HEADERS_UNSUPPORTED`，有 Custom 候选时继续原子回退。所有候选用尽后返回 `STRATEGY_ALL_CANDIDATES_FAILED`，具体稳定错误码位于去敏 `failures[]`。MIME/Codec 来自容器 Probe 与已验证的 `MediaCapabilityReport.native.*.contentType`，绝不从扩展名猜测。

NativeMediaPipeline 只消费和管理 HTMLVideoElement 及其原生音频，不输出 `VideoFrame`，也不实现 WebCodecs、WASM、MSE、HLS、DASH、AudioWorklet 或自定义 Renderer。`requestVideoFrameCallback` 仅用于呈现/丢帧/媒体时间统计。

`close()` 会移除事件监听、取消帧回调、停止播放、撤销引擎拥有的 File Object URL，并移除引擎创建的 video；调用方提供的 video 节点不会被删除。所有异步回调都带 load epoch 检查，旧源不会继续发事件。

## Phase 12 atomic candidate initialization

每个 attempt 使用唯一 token，并缓冲 pipeline/renderer/AI 事件。成功 commit 后先发布冻结的
`PlaybackDecisionTrace` selected 快照，再激活 `backendchange`、ready 和运行事件。失败 attempt
按相反所有权顺序关闭 pipeline、renderer、preview、canvas/video surface 和订阅，然后从零创建
下一候选。source/Range/container/target、显式取消、epoch 失效和 close 不进入下一候选；autoplay
用户手势限制发生在候选已成功提交之后，也不会触发后端切换。

当前 Core 真实初始化 Native、WebCodecs Custom，以及显式 `wasmBaseUrl` 下的 approved
libvpx VP8 video-only Custom。WASM 与 WebCodecs 注入同一个 `CustomMediaPipeline`，失败候选
完整清理后由同一原子控制器切换。MSE 和其他 WASM Codec 仍只记录稳定 unavailable；Decision
Trace 不包含 URL、header、Codec private data、Frame、PCM、字幕正文或原始异常。

## Phase 4/5 CustomMediaPipeline

音频需要补充时暂时绕过视频低水位滞回，使复用流中的下一音频包能继续进入解码器；视频帧数、
时长、预留帧和解码队列硬上限继续有效。视频等待硬容量时优先处理后续音频包，保持各轨道
内部顺序；必要时额外读取一个 Demux 响应。仅在真实 PCM 消费增长且仍需补充后恢复一次前读资格；所有待处理压缩包合计不超过 32 MiB/65536 个。
音频欠载只在当前 epoch 的 PCM 恢复消费后发布一次
`playing` 并清除公共缓冲快照；PCM 入队、读取共享时钟和暂停/旧 epoch 消息不会触发恢复。

策略最终选择 `webcodecs`，具体视频 capability 为 `supported`，且意图为 `frame-access`、`filters`、`editing` 或 `ai-enhance` 时，core 初始化 CustomMediaPipeline。存在音轨时再次验证具体 AudioDecoder capability，并在同一个 Demux Worker response 内将音视频 packet 分别送入两个有界路径；缺失或不支持音频能力不会静默无声成功。Phase 6 还要求 Renderer 和输出 canvas 成功初始化后才发布 Custom `ready`。

```ts
const engine = createMediaEngine()
await engine.load({
  target: '#player',
  source: { kind: 'file', file },
  intent: 'frame-access',
  customVideo: { maxDecodedFrames: 8, lowWaterMark: 3 },
})
await engine.play() // 启动解码泵、音频输出和 rAF render loop

const decoded = await engine.readVideoFrame()
if (decoded) {
  try {
    consumeFrame(decoded.frame)
  } finally {
    decoded.frame.close()
  }
}
```

CustomMediaPipeline 通过 Phase 2 `DemuxWorkerController` 和既有 start/read/seek/close 协议获取压缩 packet。Probe 的 MIME、Codec、codecPrivate、轨道尺寸决定配置；不复制 Range Loader 或容器 parser，也不从扩展名判断格式。

默认高水位同时限制 decoded/reserved frame 数量 8、`decodeQueueSize` 8 和缓冲 duration 1 秒。达到任一上限后不再请求 Demux packet；queue 降到低水位 3 且 decoder dequeue 后恢复。packet response 仍受 Phase 2 32 MiB Worker 消息预算约束，pending reader 上限为 64。

seek 提升 epoch，停止旧 pump，关闭 queue Frame，拒绝旧 reader，reset/reconfigure decoder，再调用 Phase 2 关键帧 seek。新 epoch 从 key packet 开始，target 之前的 preroll Frame 会 close；连续 seek 只有最后 epoch 可以完成。Demux EOS 后必须等待 `flush()` 产生的 Frame，queue 耗尽后才返回 `null` 并进入 ended。

音频输出链使用 AudioDecoder → Float32 PCM → 有界 ring/MessagePort/SAB → AudioWorklet → GainNode。AudioContext 实际消费采样数是主时钟；无音轨使用墙钟。seek 提升统一 epoch，跨越 target 的 audio block 按 sample 精确裁剪，EOS 只有视频 queue 与音频 PCM 都 drain 后才 ended。当前不实现 time-stretch 保音调。`readVideoFrame()` 仍保持 Phase 4 即时 pull 和调用方所有权；只有调用方把返回 frame 传给 Renderer 后，Renderer 才接管并 close。

`close()` 终止 Demux Worker、关闭 VideoDecoder、清空并 close 未交付 Frame、拒绝 reader/seek/Worker Promise、清除 operation timer 和监听器。已经由 `readVideoFrame()` 交付的 Frame 不会被 pipeline 再关闭。

## Phase 8 subtitles

真实 AI 的 `setAiPostProcess`、输出时隙、首次校准、诊断和阶段恢复语义见 [公共配置](../../docs/api/ai-postprocess.md)。Core 只负责组合：GPU 运算与模型属于 postprocess。切换请求排队并等待旧 GPU 工作；设备丢失使旧图明确 failed，普通解码/音频继续，重新开启 AI 需要重载会话。Windows Chrome 实测、长跑与启动入口见 [验收报告](../../docs/development/ai-usability-acceptance-2026-11-14.md)。

Core 只组合字幕生命周期：为 Native 注入 `HTMLVideo.currentTime`，为 Custom 注入现有 AudioContext 主时钟或无音频墙钟；为内嵌字幕创建独立、受限的 Demux 会话；将轨道、cue、状态、样式和诊断事件转发到公共引擎边界。字幕不会进入 VideoDecoder、Renderer、AI stage、`VideoFrame` 或 `GPUTexture`。

```ts
const track = await engine.addSubtitleTrack(
  { kind: 'url', url: 'https://media.example.com/subtitles/zh.ass' },
  { id: 'zh-ass', language: 'zh', name: 'Chinese' },
)
await engine.selectSubtitleTrack(track.id)
engine.setSubtitleStyle({ fontSize: 42, color: '#FFFFFF', outlineWidth: 3 })
```

选择轨道、seek、换源、remove 和 close 会提升或检查字幕 operation/epoch，旧异步加载和迟到 cue 不再更新 Overlay。`closeSubtitles()` 关闭本次媒体的字幕内核；重新启用需要重新 `load()`。菜单、字体选择器、拖拽位置编辑器和控制条属于 Phase 9。

## Phase 9 playback and preview

Core 将 Native video state 与 Custom AudioContext/MediaWallClock、queue horizon 和 presentation observer 投影为相同的 `PlaybackSnapshot`。所有时间是安全整数微秒，played/buffered 范围排序、裁剪、合并相邻/重叠段并受数量上限保护。`buffering` 与主 state 正交，error 只发布 code/recoverable 摘要。

Native 网络 `progress`/`stalled` 不等于播放缺帧；只有未暂停/结束/seek 且 `readyState` 低于
`HAVE_FUTURE_DATA` 时才发布播放缓冲状态。媒体已有后续数据时只更新 ranges，并清除旧缓冲标志，
避免正常下载通知让 UI 和活跃播放计时卡在 buffering。

Native preview 使用隔离 muted media element 和有界 canvas，不 seek/pause/read 活动 video。Custom 通过可选 provider 生成安全 Blob；没有 provider 时 capability 为 false。共享 manager 校验尺寸、像素、MIME、字节、timeout、AbortSignal、latest-wins 与 load epoch，失败返回 `null`。fullscreen 以共享 target container 为边界，Custom PiP 明确不支持。

## Phase 6 presentation

```text
Demux Worker -> VideoDecoder -> bounded VideoFrame queue
             -> CustomRenderLoop -> VideoFrameScheduler -> Managed Renderer -> canvas
AudioDecoder -> AudioWorklet -> AudioContext sample clock -----------^
no audio     -> MediaWallClock --------------------------------------^
```

`auto` renderer selection is WebGPU -> WebGL2 -> Canvas2D. A caller canvas is reused. A container receives one engine-owned canvas without clearing existing children. A caller video is replaced by the Custom canvas and restored on teardown; no hidden HTMLVideo drives Custom rendering. Native playback continues to reuse/create only the Native video element.

The rAF loop has at most one in-flight `readVideoFrame()` and one retained frame. The Phase 5 scheduler waits early frames, presents on-time frames and closes late/stale frames as drops. AudioContext consumed sample frames remain the master clock when audio exists; `MediaWallClock` is used otherwise. Pause stops new feed/read/render, resume cannot create a second loop, rate changes remain clock mappings, and seek stops the old generation before the shared epoch advances. Old pending reads may settle but are immediately closed and cannot be consumed by the new generation. EOS still comes only from the Custom pipeline after video decoder/queue and audio PCM drain.

SR prefetch keeps the next decoded source across jittered display callbacks and catches up only past one output slot, retaining the 50 ms late-drop limit. `aiPostProcess.sceneCutProtection` selects conservative chromatic-cut protection (default) or unprotected RIFE. A protected cut borrows A with its original timestamp and contributes no genuine interpolation; subsequent SR remains genuine enhancement. Seek propagates reset to temporal detection before stale work can start a model. Public detection diagnostics distinguish held synthesis requests (including calibration) from generation/presentation counts.

`setVideoFilter()` and `setVideoTransform()` update an active Custom renderer. A non-`none` load-time filter converts `normal`/`low-power` intent to `filters`, excluding Native during strategy ranking. `switchRenderMode({ pipeline: 'native' | 'custom' })` now rebuilds the session while restoring position, playing state and external subtitle selection; the session epoch advances. `setVideoFilter()` on Native uses this migration. A failed switch attempts to restore the previous session.

`videopresentation` reports successful Custom renderer submissions with the session epoch, decoder epoch, video PTS, master-clock time and signed `driftMicros` (PTS minus clock). Waited, dropped, rejected and stale frames do not emit it. This is scheduler diagnostics, not physical display/speaker A/V drift; no Frame or PCM is exposed.

Custom audio calls `detectAudioTransportCapabilities()` when constructing its output. This independent shared-PCM check allows SAB in isolated environments even though the initial `includeWasm: false` snapshot defers WASM capability detection; it never probes SIMD or WASM threads.

When a cropped first PCM block fills MessagePort slots before the configured startup duration is reached, requested playback may decode into the existing bounded holdback. Held blocks plus in-flight audio decodes stay within `maxDecodeQueueSize`; startup still waits for `startBufferDuration`, and pause stops this refill. This avoids a startup deadlock without enlarging buffers or lowering the audio threshold.

Audio packets remain reserved after decoder dequeue until their PCM arrives (or the decoder explicitly reports a fully skipped preroll packet). Old-epoch output cannot release new reservations, and reset/flush/close clear them. This bounds asynchronous PCM completion rather than relying solely on the compressed queue size.

Renderer `device.lost` first attempts in-place WebGPU rebuild; failed rebuild or unrecoverable WebGL2 context loss triggers Managed fallback. Core exposes renderer kind/state/stats and stable events only. `close()` cancels rAF, invalidates pending reads, closes the renderer, releases GPU/GL resources and listeners, removes/restores only engine-owned canvas nodes, then closes decoder/audio/worker resources. After close no renderer, frame, state, error or clock callback is forwarded.

Renderer loss/rebuild also discards completed outputs retained for a future clock slot and invalidates pending reads. Recovery resumes presentation only while playback is requested and no Seek is active; a user pause during recovery stays paused. Seek propagates reset to both temporal and spatial AI stages, so old SR output is released before returning to Core.
