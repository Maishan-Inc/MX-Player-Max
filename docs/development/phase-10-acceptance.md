# Phase 10 验收记录

2026-11-29：当前v6 source `f0b2525f…` / demo `7e898c23…` 已实际完成Chrome158.0.8127.37的VP9 22项、AV1 24项专项，真实Worker/像素/原子回退/Seek/EOS/既有Opus音频通过。Audio/Core新补帧逻辑的共同源码验证成立；Codec产物与v5相同，公开restricted与threaded/法律/独立机器/其他profile/grain/HDR/实机限制保持。AI同源码完整短资格与1800秒仍在[当前队列](evidence/rife-vp9-av1-2026-11-15/rife-audio-refill-formal-v6-1795880841789/status.json)验证，整体未完成。

2026-11-28：v5 `eead7baa…`/Chrome 158.0.8127.37 的 VP9 22 项、dav1d AV1 24 项专项已通过，现有生产候选与审查默认值保留。当前 v6 修改仅涉及共享 PCM 反馈与 Core 有界补帧，须重新绑定共同源码进行适用回归；不能继承 v5 媒体资格。公开 VP9/AV1 WASM 仍 restricted，threaded host glue、法律/专利、独立机器重建及未验证 profile/grain/HDR/其他实机分别 pending。技术和发布状态见 [三阶段任务](rife-vp9-av1-tasks-2026-11-15.md)。

2026-11-22 最新：source6d0e/3f4d的当前Chrome158专项VP922/AV124全部通过，正式插件/公共工厂/Core原子回退与真实像素/既有音频范围见[共同Codec复核](evidence/rife-vp9-av1-2026-11-15/source-feature-codecs-review-2026-11-21-v1.md)。VP9/AV1保持restricted，线程、法律审查、独立机器重建与HDR限制不扩张；20个JS包结构检查通过不等于二进制批准。AI十例9/10另有[本修订报告](evidence/rife-vp9-av1-2026-11-15/source-feature-final-2026-11-22-1795279954773/delivery-final.md)。下方日期化记录是历史时点。

2026-11-15 接续说明：公共 codec 工厂、完整轨道声明、Core 注册/审查过滤、AI/WASM 后备和视频 WASM＋既有 WebCodecs 音频组合已接通。当前 Chrome157 双环境已完成20项接入/逐帧像素回归；连续40秒专项与最终共同修订回归状态见 [三阶段任务](rife-vp9-av1-tasks-2026-11-15.md)。VP9 仍为 restricted，缺审查、clean-room 构建及 threaded host glue，公开分发范围仍为批准的 VP8 single/SIMD。以下日期化记录保留原历史判定，不将旧“Core未注册”当作本轮源码状态。

日期：2026-08-12；审核更新：2026-08-20

## 实现状态

Phase 10.2 单 Codec 垂直切片已实现，并于 2026-08-20 完成项目所有者授权及许可证/专利审核。
Phase 10 总体仍未完成：10.3 其余视频 Codec、10.4 WASM 音频和 10.5 FFmpeg 尚未接入。

2026-09-07 增加了 **restricted VP9 技术切片**，但它不改变上述发布结论：

- 使用 libvpx `v1.15.2` / `d168454...` 和 Emscripten 4.0.15 构建了 single、SIMD、threaded 三个真实 VP9 WASM 模块；hash、字节数和 imports 记录于 `packages/decoder-wasm-vpx/wasm/PROVENANCE.md`。
- 真实 641x359 video-only WebM fixture 经仓库 Demux、WASM Manager 的哈希校验与加载、libvpx、MXWF ABI 解码；profile 0 8-bit 输出 I420，profile 2 10-bit 输出 I420P10。技术测试显式使用 `requireApprovedReview: false`，另有测试确认默认门禁在请求资产前拒绝 restricted VP9。
- VP9 测试现在直接使用 Demux 输出的轨道，不注入 profile 或位深；插件从 `vp09.PP.LL.DD` 读取两者，拒绝与轨道元数据冲突的声明。`audit:vp9` 会逐一验证三个二进制的大小、SHA-256、导出与导入形态。
- MXWF ABI 已可校验 I420/I422/I444 与高位深 plane；VP9 profile 0/2 的实际声明只接受 4:2:0，符合 VP9 profile 定义。I422/I444 分别需要 profile 1/3，尚未作为 VP9 可用能力发布。
- VP9 binary review 状态为 `restricted`。Core 不注册 VP9 declaration，策略不会选择或下载它；npm、Browser manifest、Pages 与 Docker 产物均不包含 VP9 资产。
- 2026-09-25 本机 Windows 11 已用安装的 Chrome 153.0.8010.48 和 Edge 153.0.4234.48 在隔离/非隔离环境验证真实 Worker：`I420P10` 帧经跨线程转移后 `copyTo()` 得到 691358 字节，visible 641×359，三次 seek/reset 到 epoch 1/2/3，最后仅交付当前 epoch，无旧帧或错误。隔离环境先尝试 threaded，因缺 host glue 回退 SIMD；非隔离环境直接用 SIMD。Playwright Firefox 153 有 `VideoFrame` 但不能构造 `I420P10`，Playwright WebKit 26.5 无 `VideoFrame`。逐行证据见 [`evidence/vp9-browser-2026-09-25.json`](evidence/vp9-browser-2026-09-25.json)，命令为 `pnpm test:vp9:browser`；这些 headless 结果不替代物理 macOS Safari 或 latest-two-stable 全矩阵。
- 尚未完成：HDR metadata fixture、show-existing-frame/superframe 专项 fixture、Firefox 10-bit 帧格式降级方案、latest-two-stable/physical Safari 矩阵、threaded host glue、许可证/专利发布审查。

本次交付范围固定为审核通过的 libvpx VP8：

- 上游 libvpx `v1.15.2`，commit `d168454ecd099805c675d4a98c66f4891373302a`。
- 仅支持 video-only VP8 profile 0、8-bit I420；不包含 VP9、AV1、H.264、HEVC、VVC 或音频。
- `BrowserWasmDecoderRuntime` 使用真实 `WebAssembly.compile()` / `instantiate()`。
- MXWF Frame ABI v1 固定 descriptor、I420 plane/stride、visible/display rect、微秒时间、颜色
  metadata、frame token 和必要复制边界。
- `@mx-player-max/decoder-worker` 复用既有 session/request identity、epoch、reset、flush、
  transferable `VideoFrame`、旧帧关闭和错误清洗控制面。
- Core 只有在显式 `wasmBaseUrl` 时向 `CapabilityContext` 注入 approved VP8 declaration；
  普通 HTMLVideo/WebCodecs 探测阶段使用 `includeWasm:false`，只有 WASM candidate 初始化时才
  调用 `detectWasmCapabilities()`。
- WebCodecs candidate 初始化失败后由同一个原子候选控制器回退 WASM。隔离环境 threaded
  初始化失败后由 Manager 顺序回退 SIMD/single，失败 candidate 不提交事件或旧 epoch 画面。
- 无音轨 Custom 路径在首个可交付视频帧到达时锚定墙钟，避免真实软件解码启动延迟使首批
  帧全部被调度器判为 late drop。

## 资产与供应链

Review 结论为 `approved`。项目所有者于 2026-08-20 确认所需授权已经取得；该仓库记录是授权
记录，不构成独立法律意见。BSD-3-Clause 全文保存在
`packages/decoder-wasm-vpx/third_party/libvpx/LICENSE`；上游 `PATENTS` 的 WebM 实现专利授权
及诉讼终止条款原文保存在同目录。

| Variant | Bytes | SHA-256 | 构建/运行状态 |
|---|---:|---|---|
| `single` | 113304 | `d8de9e34abade1d60ebd4646d98681dacf3c688d2f38dc7b1e1c15c699f1c5ba` | self-contained，zero imports |
| `simd` | 135291 | `79e784506b25160e650c02d6d87213075188f98fda1e829a342ad4cad980853d` | `-msimd128`，zero imports |
| `threaded` | 139725 | `422c57f2634f6e24d2745b01dcf54a4cd2da0ba079fe60f85a0377041becb07f` | real pthread/shared-memory build；10.2 无 host glue，预期初始化失败并回退 |

Toolchain 与编译选项：Emscripten `4.0.15`，release commit
`b412b6307e541b93dd93f01b61181e15c17302ec`；libvpx 配置禁用 VP9、VP8 encoder、shared、docs、
examples、tools、tests、webm-io 和 libyuv；公共 link flags 为 `-O3`、
`-sSUPPORT_LONGJMP=wasm`、`--no-entry`、`-sSTANDALONE_WASM=1`、`-sFILESYSTEM=0`、
`-sALLOW_MEMORY_GROWTH=0`、`-sINITIAL_MEMORY=268435456`、`-sMALLOC=emmalloc`。
SIMD 增加 `-msimd128`；threaded 使用 `--enable-multithread`、`-pthread` 和 decoder threads=2。

当前仓库保留 `native/mxwf_vpx.c`、资产审计脚本和完整 provenance，但没有提交自动获取
toolchain/upstream 并重建二进制的脚本。本环境没有重新编译三份资产；`audit:wasm` 只证明现有
文件的字节数、SHA-256、imports/exports 与记录一致，不等价于可复现构建证明。发布审批前必须
补做独立 clean-room rebuild 作为可复现性证据；该技术证据不撤销已完成的许可证/专利授权。

Browser release manifest 将 `single`/`simd` 记录为 `publishable:true` 并锁定审核清单 SHA-256；
`threaded` 因缺少 Emscripten pthread host glue 记录为 `publishable:false`，reason 固定为
`threaded-host-glue-unavailable`。三者的 review 均为 `approved`。

## 媒体样本

- 文件：`webm-vp8-p0-8bit-642x358.webm`
- 输出：WebM、VP8 profile 0、8-bit `yuv420p`、642x358、30000/1001 fps、1.001 s、无音频
- 输出 bytes：45408
- 输出 SHA-256：`31cc0a477479e3acde7e336769d068cd57d4d18fab8904ba9e44a47bab7ab95a`
- 来源：`https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm`
- 来源许可：CC0 / public-domain dedication
- 来源 SHA-256：`c6f8a348953395598a9a73b9bab1676436410797bce9f398f4be1531d6e76dda`
- 生成工具：FFmpeg `9.0-full_build-www.gyan.dev`

完整转码命令、工具 archive hash 和来源记录位于 fixture 同目录 `PROVENANCE.md`。

## 规模与聚焦测试

Phase 10 Manager/Worker/VP8 实现规模：

| 范围 | 源码 | 测试 |
|---|---:|---:|
| `decoder-wasm` | 1320 lines / 10 TS files | 662 lines / 8 TS files |
| `decoder-worker` | 499 lines / 1 TS file | 156 lines / 1 TS file |
| `decoder-wasm-vpx` | 736 TS + 389 C lines | 454 lines / 4 TS files |

聚焦自动化结果：types 22、capabilities 19、strategy 13、decoder-wasm 34、decoder-worker 6、
decoder-wasm-vpx 13、decoder-webcodecs 57、core 124，合计 288 tests。全仓 `pnpm test` 精确为
491 tests。分布为：types 22、audio 32、capabilities 19、decoder-wasm 34、decoder-worker 6、
demux 44、platform 12、postprocess 16、renderers 16、strategy 13、subtitles 46、
decoder-wasm-vpx 13、decoder-webcodecs 57、core 124、sdk 4、ui 18、browser 10、react 1、vue 1、
demo 3。真实 VP8 packet 测试经过
仓库 Demux，使用真实 `.wasm` compile/instantiate/decode，不使用 fake packet 作为解码结论。

浏览器证据：

- Windows Playwright Chromium desktop：非隔离 single，WebCodecs 失败后选择 WASM，渲染非空
  Canvas；连续两次 seek 后 epoch >= 2，队列与 decode queue <= 4，未请求 threaded。
- Windows Playwright Chromium desktop：隔离环境先请求 threaded，初始化失败后只请求 SIMD，
  播放与非空 Canvas 渲染不中断。
- Windows Playwright Firefox：非隔离 single，真实样本渲染非空 Canvas，未请求 threaded。
- Playwright WebKit 与物理 macOS Safari 最新两个稳定版本的真实 VP8 播放均未作为通过证据；
  物理 Safari 保持 pending。

## 完整自动化门禁

| 命令 | 结果 |
|---|---|
| `pnpm typecheck` | passed；20 个工作区项目 build + strict typecheck |
| `pnpm test` | passed；491 tests |
| `pnpm build` | passed；20 个工作区项目及 Demo production build |
| `pnpm test:browser` | passed；19 passed / 5 skipped；Chromium desktop/mobile、Firefox、Playwright WebKit |
| `pnpm --filter @mx-player-max/decoder-wasm-vpx audit:wasm` | passed；三变体 bytes/hash/imports/exports |
| `pnpm test:release` | passed；含 approved VP8 hash/manifest、single/SIMD 发布和 threaded 技术排除 |
| `pnpm verify:packages` | passed；19 publishable packages 的 package/tarball 结构 |
| `git diff --check` | passed |

## Pending 门禁

- [approved] Phase 10.2 项目所有者授权与许可证/专利发布审核。
- [pending] clean-room 可复现 WASM 重建证据。
- [pending] 物理 macOS Safari 最新两个稳定版本及 latest-two-stable 浏览器矩阵。
- [pending] 长时间 seek/内存/CPU/功耗压力测试；当前仅有有界队列、旧 epoch 和 debug live bytes 自动化。
- [pending] Phase 10.3 其他视频 Codec 插件。
- [pending] Phase 10.4 WASM 音频与 PCM ABI。
- [pending] Phase 10.5 FFmpeg 兜底与各自发布许可收口。
- [approved] 将现有 libvpx VP8 三个二进制标记为 `approved`，发布 `single`/`simd`，技术性排除 `threaded`。

Phase 10.2 的许可证/专利门禁和项目所有者授权已完成，后续阶段可继续使用批准的 VP8 资产。
自动化仍只证明仓库合同；`threaded` host glue、实机浏览器和其他 Codec 必须按各自技术门禁继续验证。

## 2026-11-15 专用Codec接入进展

VP9公共工厂/策略/Core原子回退已完成当前Windows Chrome技术验证，22项隔离/非隔离、8/10-bit像素与40秒真实Opus连续播放通过；资产仍restricted。dav1d1.5.4 AV1 Main8bit420新增实际single/SIMD、公共MXWF/Worker/工厂/Core；同机器独立构建目录的二进制SHA一致，Main8与真实10-bit/grain排除、输入边界/内存/reset34单测及六组MP4/WebM/odd逐帧Chrome参考通过，完整SDK矩阵正在运行。后续验收详见[VP9](vp9-sdk-acceptance-2026-11-15.md)、[AV1](av1-dav1d-acceptance-2026-11-15.md)；旧491/20包计数是原阶段时点，不替代当前自动计数。两个新codec均无公开发布审批，AV1线程变体已排除，现有VP8批准不扩展到其他codec。
