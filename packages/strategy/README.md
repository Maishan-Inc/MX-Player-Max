# @mx-player-max/strategy

视频 WASM 工厂声明采用已校验媒体轨道的完整 Codec 字符串。可通过 `CapabilityContext.wasmAudioBackend: 'webcodecs'` 声明现有音频后端组合意图，策略仍独立检查真实 AudioDecoder 能力与 Codec/声道范围，候选用 `audioBackend` 和 reason 明确记录；不要求或伪造 WASM 音频支持。AI 消费者也可回退到已声明的 WASM 视频。普通播放继续优先 Native，帧处理优先实际支持的 WebCodecs。

媒体格式优先、能力检测驱动、平台策略可插拔的后端选择器。

```ts
const context = { snapshot, media: report }
const engine = createStrategyEngine(platformPolicy)
const evaluation = engine.evaluate(mediaDescriptor, 'normal', context)
const ranked = engine.rank(mediaDescriptor, 'normal', context)
const selection = engine.select(mediaDescriptor, 'normal', context)
```

`evaluate()` 在一次平台策略调用中返回调整前候选、有效 adjustment、调整后排序和 selection，
供 Core 构建去敏 Decision Trace 与按序初始化。`rank()` 和 `select()` 保持兼容，调用方不应把
evaluation 当作跳过实际后端初始化验证的依据。

策略只从已验证能力生成候选：

- HTMLVideo 需要媒体报告确认原生组合可播放；
- WebCodecs 需要每条现有音视频轨的具体配置通过 `isConfigSupported`，并存在 WebGPU/WebGL2/Canvas2D 渲染器；
- WASM 需要调用方显式传入匹配 Codec 的 `WasmDecoderDeclaration`，仅有 WebAssembly API 不代表存在解码器。

候选按 `score DESC -> 固定后端优先级 -> candidate id ASC` 排序。平台插件只能返回 `PlatformScoreAdjustment`，未知候选、重复调分和非有限分数会被忽略。
