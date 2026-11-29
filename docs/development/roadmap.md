# 分阶段开发流程

2026-11-29：RT4KSR 五个折叠卷积的空间配对已实现。720p30 完整 RIFE＋SR 输出 1440p60 的 60 秒平均门槛在本机两环境均通过；未完成同源码长期及跨浏览器验收。 [v8 实现、对照和后续门槛](sr-deploy-spatial-pair-v8.md)。以下旧版本进度按其日期保留。

2026-11-28：v5 提交资源复用已在同源码 44/44 短资格验证，长期队列因隔离组合音频欠载及游戏中断 failed，未建立完整十例资格。当前 v6 共享 PCM 正常消费反馈与 Core 连续有界补帧已有失败先行合同，CPU 工程及新源码媒体/长期仍待验证，GPU 保持停止。VP9 正式候选/dav1d AV1 插件已实现，公开 WASM 仍 restricted；[当前任务与证据](rife-vp9-av1-tasks-2026-11-15.md)保留三阶段条件、原失败及全部独立审查缺口。下方日期化段落是历史快照。

2026-11-22 当前三阶段source6d0e/3f4d：RIFE第二轮完整实现、原六档/A长期和C原平均门槛通过；B非隔离音频欠载失败，C持续低速区间仍限制体验，整体active。VP9正式候选与dav1d AV1专用WASM已通过Chrome158专项22/24，公开资产restricted。[本修订交付、身份、完整窗口及退出](evidence/rife-vp9-av1-2026-11-15/source-feature-final-2026-11-22-1795279954773/delivery-final.md)记录1002单元/140文件、50质量检查和20个JS包结构。绑定复用候选未采用，发布/其他实机/物理音画/Docker继续各自pending；下方旧阶段记录不覆盖当前事实。

2026-11-15 阶段10.3接续：已有VP9切片现通过公共codec工厂进入Core正式组合边界；生产审查过滤保持restricted不可选择，内部工装验证完整轨道、原子WebCodecs回退、既有音频和8/10bit帧像素。AV1 dav1d及AI共同最终长测继续按 [三阶段任务](rife-vp9-av1-tasks-2026-11-15.md) 顺序推进，技术接通不等于公开可发布。

本文件是阶段计划的概览。每阶段的任务、测试和退出条件见 `execution-plan.md`，那份文件是阶段编号的唯一权威。

## 阶段 0：规范与脚手架

交付 Monorepo、包边界、公共类型、CI 基础、Docker 演示站、文档和许可证清单模板。验收：所有包能被发现，根目录类型检查和空测试命令可执行。

## 阶段 1：公共类型与能力探测

实现 `SourceDescriptor`、`TrackInfo`、`MediaDescriptor`、`CapabilitySnapshot`、`BackendCandidate`、错误码和事件契约。实现浏览器/设备/渲染器/WASM 探测与缓存。验收：三浏览器返回结构一致的快照。

## 阶段 2：Range Loader 与容器抽象

实现本地文件读取、远程 CORS/Range、取消、重试、缓存和最小探测。实现 Container Adapter 接口，先接入 Matroska，随后 MP4/WebM。验收：能读取轨道、Codec 配置、duration、关键帧和字幕包。

## 阶段 3：NativeMediaPipeline

实现普通播放、原生进度、seek、音量、倍速、全屏、HDR 保留、错误转换和基础字幕覆盖。验收：常见 MP4/WebM 在 Chrome、Firefox、Safari 正常播放。

## 阶段 4：WebCodecs CustomMediaPipeline

实现视频 Decoder Adapter、Packet Buffer、Frame Queue 和 seek epoch。优先接入 H.264/VP8/VP9/AV1。验收：能逐帧输出 `VideoFrame`，连续 seek 不产生旧 epoch 画面。

## 阶段 5：音频时钟与 AudioWorklet

实现 `AudioDecoder` Adapter、PCM 标准化、AudioWorklet Processor 和有界 ring buffer，以 AudioContext 时钟驱动视频显示。验收：AAC/Opus/MP3 连续播放 30 分钟无明显漂移。

## 阶段 6：WebGPU/WebGL2/Canvas2D 渲染器

实现视频色彩、旋转、裁剪、滤镜接口、HDR 能力标记和渲染器降级。验收：WebGPU 不可用时仍可播放，滤镜功能明确降级。

## 阶段 7：AI 后处理（插帧与超分）

在阶段 6 的渲染器和滤镜接口之上实现 AI 帧变换层。**与 WASM 解码器无关**——AI 消费已解码的 `VideoFrame`，与解码后端正交。

采用拉取式帧源：呈现循环按音频时钟从后处理链拉取帧，而非推送式滤镜。管线顺序为 色彩转换 → 插帧 → 超分 → 滤镜 → 渲染 → 字幕覆盖。

分期交付：契约层（类型、能力探测、策略打分、passthrough 骨架，已随阶段 0/1 落地）→ 超分 WGSL → 运行时 governor → 插帧 WGSL → 跨浏览器加固。**模型许可证与专利审查必须在契约层阶段完成**，不得推迟。

需要把阶段 10 的 manifest schema、加载器和哈希校验提前到本阶段（发布渠道仍留在阶段 12）。

验收：WebGPU 不可用或为 fallback adapter 时干净回退到 passthrough；档位变化作为 SDK 事件上报；AI 失败必须降级为正常播放而非中断。详见 `docs/ai/`。

## 阶段 8：SRT/ASS 字幕内核

实现 SRT、ASS/SSA 解析器，接入内嵌与外挂字幕，定义轨道枚举与样式数据模型，字幕覆盖层同时适配原生和自定义渲染路径。菜单与编辑器 UI 属阶段 9。验收：字幕由媒体时钟驱动，seek 后立即显示正确 cue，输入不执行 HTML 或脚本。

## 阶段 9：UI 包

建立 `packages/ui`，用框架无关的原生 DOM 实现控制条、进度预览、字幕菜单与样式编辑器、设置/统计/关于浮层和主题变量。外观参考 MX-Player-Pro 的交互模式，不复制其源文件；视觉语言对齐 MXAnime-CMS 内置的 MX-Player（黑白单色、底部遮罩、圆形按钮、全宽细进度轨）。验收：同一套 UI 在 `<video>` 与 `<canvas>` 两条路径下行为一致，引擎不反向依赖 UI。详见 `ADR-0004` 与 `ADR-0006`。

## 阶段 10：WASM Decoder Manager

建立 Codec 插件注册、单线程/SIMD/多线程选择、WASM 哈希校验、懒加载、缓存和失败回退。先接入 libvpx、dav1d、libde265、OpenH264，再接入 VVdeC 和 FFmpeg 兜底。

当前状态：10.2 已完成并审核通过 libvpx VP8 8-bit I420 单 Codec 垂直切片，包括真实 WASM、
MXWF 帧 ABI、共享 Worker、Core Custom Pipeline、WebCodecs 原子回退和 Chromium/Firefox
真实样本渲染。只有显式 `wasmBaseUrl` 才启用；Browser release manifest 发布 single/SIMD，
并因 host glue 缺失技术性排除 threaded。
10.3 其余视频 Codec、10.4 WASM 音频、10.5 FFmpeg 与独立许可/专利发布审查继续 pending。

## 阶段 11：浏览器平台优化

实现 Chromium/WebKit/Gecko 可插拔优化和 Issue 黑名单。平台策略只能改变候选评分，不得创建不存在的能力。

当前状态：增强快照、可注入运行时探测、标准/Gecko 播放诊断、显式 WebCodecs 加速观测、
版本/Issue/失效日期/回归样本约束和 Firefox #1918769 负向评分规则已完成。真实 latest-two-stable
Chrome/Firefox/macOS Safari Codec 与系统能力验证继续作为环境门禁。

## 阶段 12：SDK、演示站与发布

当前状态：自动化发布就绪已完成。Browser ESM/IIFE、公开 API 诊断工作台、统一发布元数据、Manifest/SHA/SRI、19 包 pack/consumer smoke、Docker 配置与 CI/Release 门禁均已交付。现有 libvpx VP8 WASM 审核已通过；真实 Docker、latest-two-stable/物理 Safari、未来 Codec 各自审查和真实 npm/CDN 发布仍是明确的后续环境门禁；Phase 12 不重复实现控制逻辑。

## 阶段 13：质量、安全与性能固化

当前状态：已完成 7 媒体 + 2 字幕的确定性样本矩阵、Native/WebCodecs 真实媒体 Playwright、
postprocess 数值/资源/epoch 固化、明确 Range/Worker/Audio/GPU 错误、隔离/非隔离性能 smoke、AI/WASM
供应链审计、CSP 与 Docker 双模式静态合同，以及以
[`evidence/current-test-counts.json`](evidence/current-test-counts.json) 为准的自动计数漂移门禁。

最终发布仍 pending：Chrome/Firefox latest-two-stable 和物理 macOS Safari 未执行；本地 30 分钟
automation 已运行但启动、缓冲和帧丢失阈值未通过，独立音画漂移/CPU/功耗仍不可观测；本机无 Docker CLI，
Phase 10.2 WASM 审批已通过；当前阻塞项仅为实机、性能和 Docker 技术证据。不得用 Playwright、
fake runtime 或短 smoke 填充这些行。完成后才进入 HLS/DASH、PGS/VobSub、移动端和 DRM 子项目。

2026-11-14 当前 Windows Chrome `157.0.8103.51` 已完成 Native/WebCodecs/VP8 WASM 功能复测，
后台 50 项回归、742 项单测及构建/类型检查通过；四组 30 分钟长跑全部完成，所有已测指标
符合原阈值。Native/Custom 保留各自修复版本的指纹，CPU 进程采样已实现。完整性能门禁仍需
独立首音与物理音画漂移测量；Chrome 上一稳定大版本及其余实机浏览器未在此次运行。最新状态见
[`windows-chrome-acceptance-2026-11-14.md`](windows-chrome-acceptance-2026-11-14.md)。

2026-11-15补充：当前c917d284完成Windows Chrome157 / RTX5070真实AI实用化，SR720p30x2、RIFE720p30→60、组合360p30→720p60×隔离/非隔离共六组各1800秒有效AI全部达到原门槛，音频underrun/overflow与renderer fallback为零。813单元/117文件、25质量脚本、16 Chrome AI、数值/画质/校准门禁及测试退出证据见 [AI验收报告](ai-usability-acceptance-2026-11-14.md)。旧隔离SR失败、12个高负载性能失败、倍速及物理输出限制保留；完整发布门禁继续按上述范围执行。

2026-11-15第二轮当前资格：旧renderer黑画面使上述旧计数长测不能作为有效画面最终资格，原证据保留。当前renderer的原六组短测/完整模型/画质/稳定性通过，新720p完整组合和持续1.25倍速未达门槛。VP9公共候选/Core回退完成22项Chrome；dav1d AV1 Main8bit420专用single/SIMD、公共MXWF/Worker/工厂/Core完成24项Chrome（含独立像素/色彩、双环境40秒真实Opus），40项AV1单测和全仓933单测通过。VP9/AV1仍restricted，法律/线程/实机范围独立pending。三阶段共同修订冻结后的适用回归和原六组各1800秒AI长期资格尚待执行；详见[当前任务](rife-vp9-av1-tasks-2026-11-15.md)和[AV1验收](av1-dav1d-acceptance-2026-11-15.md)。
