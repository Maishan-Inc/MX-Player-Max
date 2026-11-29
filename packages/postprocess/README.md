# @mx-player-max/postprocess

RT4KSR x2 的四个 body deploy 卷积和一个 tail deploy 卷积默认成对计算横向像素，共享采样但独立累加。输出仍为相同的 rgba16float 激活和 2× RGBA8 图像；LayerNorm、上采样卷积、PixelShuffle 及未折叠模型走原路径。低层对照可用 `Rt4kSrGraphExecutor.create({ ...options, deployConvolution: 'reference' })`，不是浏览器选择或播放器画质档位。

完整 f32 RIFE 在 3×3、stride=1、输入与恒等残差相同的整组通道卷积中默认让一个 GPU invocation 计算横向相邻的两个像素。两个像素共享权重和相邻采样，仍分别按原 input group / ky / kx / lane 顺序累加并应用残差、激活。`RifeGraphExecutor.create({ ..., residualConvolution: 'reference' })` 选择原单像素实现；不改变转置卷积、缓存、资源预算或输出尺寸。其他形状及半精度仍使用原路径。

2026-11-22：输出调度保留尚未落后媒体主时钟的下一相邻网格时隙。最近30次完成延迟超过目标周期且下一时隙已经落后时，才使用预计完成时刻追赶。两张输出排队的完成延迟包含先前提交，不能直接判为单图GPU吞吐不足；完成成本诊断继续保留。公共合同夹具已先复现1/1.25×各跳过一个仍符合50ms规则的时隙，随后采用修复。完整模型/输入/精度、原0.6预算、两输出上限和epoch/所有权合同沿用。

独立同候选完成B60秒/C持续300秒双环境、原六档/电影/奇数24FPS、完整数值/画质及Chrome AI23。此证据只允许采用，正式新共同源码的工程、实际媒体和十例各1800秒仍须独立验证。最新实测范围以[公共API](../../docs/api/ai-postprocess.md)和[任务记录](../../docs/development/rife-vp9-av1-tasks-2026-11-15.md)为准，不继承旧6d0e或候选长期资格。

2026-11-21：RIFE 正式采用不可变源帧 encoder 特征复用，最多拥有当前帧对的两份特征。CPU VideoFrame 对象身份、epoch 和原始尺寸共同限定缓存；上传 GPUTexture 会循环改写，不能作为键。完整 f32、全部五个 IFBlock、模型尺寸和输出数学保持。校准、retained encoder 输出及没有 CPU 身份的 GPU 输入继续执行完整参考图；reset/尺寸变化/关闭/记录失败/当前 GPU 完成失败清理 owner，旧 generation 的失败不清理新 epoch。

低层 `RifeGraphExecutor` / `WebGpuInterpolationStage` 的 `cacheSourceFeatures: false` 可禁用复用。直接执行器只有提供 `sourceFrames: [cpuFrameA, cpuFrameB]` 与 `epoch` 才启用；两张 source texture 必须是这些不可变帧的上传结果。`onExecutionProfile` 的 `passes` 只统计实际 GPU pass，另有 `cachedNodes` 与 `graphNodes`；缓存命中不伪造时间戳。SDK 自动提供符合条件的身份；应用仍按原完成/epoch/释放合同使用输出。

独立候选通过 36 项完整模型零差、11 项生命周期夹具及两侧 120 样本 GPU mean 改善 7.57% / 6.26%。SDK B40/C60 秒双环境约 60 / 59.84–60 FPS，隔离 C 的一个 56.96 FPS 窗口及累计启动丢帧保留。正式新源码的工程、共同媒体与每组 1800 秒资格继续验证，不能继承候选或旧版本长跑。见[候选证据](../../docs/development/evidence/rife-vp9-av1-2026-11-15/queued-source-feature-profile-review-2026-11-21-v1.md)。

2026-11-21正式实现提供可选`submitFrameAt/processQueued/synthesizeQueued`，提前交付带真实GPU`completion`的完整模型输出；默认`frameAt/process/synthesize`继续等待，未实现新hook的插件兼容。调用者须限制在途数量并在完成后检查epoch、呈现或释放，SDK限制为两张输出。RIFE中间纹理等待最终SR消费完成才归还；reset、close、句柄晚到和拒绝均释放一次。完成后才更新增强/插帧，旧epoch或failed管线不计增强，累计GPU完成账仍结算。字段与合同见[公共API](../../docs/api/ai-postprocess.md)。

4×4/stride2且输入通道整除4的默认转置卷积采用精确f32余数调度，完整模型、权重和原累加顺序保持，显式`transposedConvolution: 'reference'`保留参考。启用profile时`processQueued`继续等待，计时不能把提前返回句柄当作完成。合并候选的零差与B/C短测仅是独立调查；正式新源码的数值、媒体和1800秒资格按共同身份重新验证。

下一相邻时隙已经落后媒体主时钟、且最近30次实际输出完成延迟超过目标周期时，管线提前请求到预计完成时刻追赶。仍在时钟前方的时隙继续按相邻网格生成。应用应按实际提交、绘制完成和短窗口判断吞吐；配置目标FPS不保证过载时达到该值，原50ms同步规则继续生效。

AI 后处理层：插帧与超分辨率。

## 当前阶段

Phase 7 实现了拉取式 AI 链、WebGPU RIFE/RT4KSR stage、纹理池、governor、MXAI manifest/哈希加载器和真实上游权重资产。RIFE 资产明确为 Practical-RIFE 4.25；上游没有可锁定的 4.6 archive。

**超分（RT4KSR x2）已与上游 PyTorch forward 端到端对齐并可验证**：`pnpm quality:webgpu:oracle`
用真实权重跑 shipped `Rt4kSrGraphExecutor`，对 `tools/generate_rt4ksr_reference.py` 生成的
参考张量。2026-11-14 Windows Chrome 157 + RTX 5070 的原图误差为 `4.65e-3`，
运行时折叠为 12 层的部署图误差为 `3.86e-3`。同日真实视频与长跑进度见
[AI 验收报告](../../docs/development/ai-usability-acceptance-2026-11-14.md)；其他桌面浏览器暂未验收。

**插帧（RIFE 4.25）同样已与上游 `IFNet.forward` 端到端对齐**：`pnpm quality:webgpu:rife`
用真实权重跑 shipped `RifeGraphExecutor`（155 个节点、单 encoder、单次 submit、单次 fence），
对 `tools/generate_rife_reference.py` 生成的 31 个参考 stage 逐个比较：`encode`、`block0..4`
的 `flow`/`mask`/`feat`/`warped0`/`warped1`、`mask.sigmoid` 全部在 `1.8e-4` 以内，最终
`output` 为 `2.0e-3` —— 正好是 `rgba8unorm` 半个 8-bit 步长，也就是这条链的下限。SDK 因此
按能力（模型是否配置 + 会话是否 WebGPU 自定义管线）报告该 stage，UI 开关随之可用。

IFNet 的中间激活默认存 `rgba32float` 而不是 `rgba16float`：flow 是以像素为单位的位移，在该
fixture 上达到 `|5|`，半精度 ulp 已经是 4e-3 像素，而五个 block 会把各自的 flow 反馈进彼此的
warp。同一 fixture 上半精度会让 `output` 偏到 `1.4e-1`（36 个 8-bit 步长），因此出厂默认就是
门禁真正验证过的那个配置。代价是显存：1080p 下激活池约 1040 MiB（半精度约 520 MiB），
`RifeExecutorOptions.activationFormat` 可以换，`RifeGraphExecutor.activationBytes` 可以读出来。
细节与两个负向对照见 `docs/development/webgpu-harness.md`。

插帧需要队列里多留一帧：`AiPipeline.lookaheadFrames` 由 core 接到
`CustomMediaPipeline.setVideoLookahead()` 上，`AiPipeline.consumedThrough` 告诉消费者队列
真正可以释放到哪一帧 —— 不能按刚呈现的那帧释放，因为两帧之间的每个相位都还要读较早那帧。

模型失败、shader/device loss、fallback adapter 和预算超限都会保留解码/音频时钟并回退为 passthrough。Native HTMLVideo 路径不会启用 AI。

真实推理使用 `MXAI` v1 派生资产。应用在 `MXPlayerOptions.aiModelBaseUrl` 指向包含
`weights/rt4ksr/rt4ksr_x2.mxai` 和 `weights/rife/rife_v4.25.mxai` 的 HTTPS 根目录后，Core
才会懒加载、校验哈希并上传 tensor；未提供根目录时仍保留无模型的可恢复 passthrough。

具体 stage 必须提供模型；不存在无模型超分或混帧插帧实现。RT4KSR 在 CPU Float64 中合并线性的 expand/fea/reduce 与恒等残差，保留 LayerNorm/GELU；GPU 使用 f32 数学、rgba16float 激活。RIFE 使用 f32 数学和 rgba32float 激活。两个执行器按帧批量提交统一参数，卷积权重按四输出通道排列，上传缓存只保留两个借用的视频输入。尺寸改变时修剪空闲池，输出释放可重复调用。奇数 SR 输入右下补零到偶数并裁回原始 x2；RIFE 按 64 倍数右下补零再裁回原始大小。

`AiPipeline` 的节奏、实际校准与恢复、帧所有权、`gpuResourceBytes` 和诊断语义见 [公共 API](../../docs/api/ai-postprocess.md)。纯算子 profile 不包含解码/音频/最终呈现，不能倒算实际播放 FPS。

SR 单项在抖动的呈现回调之间优先保留下一解码源帧，落后超过一个时隙才追赶；容器 PTS 的取整不会额外回退一整帧。原 50 ms 迟到丢帧阈值与音频主时钟不变。

RIFE 默认采用保守切镜头保护，`sceneCutProtection: 'off'` 可关闭。32×18 源纹理采样用于色差和亮度结构检测，模型始终运行原尺寸；检测到广泛切换时借用 A，保留原 PTS，不计真实插帧，组合后真实 SR 单独计数。灰度分支比较中央24×14网格在±4×2采样位移内的最大亮度相关性；平坦无彩色端点及相关性较高的无彩色曝光变化避免直接判切。均匀灰场切换与闪光仍有双帧歧义，超出采样位移的快速运动仍可能误判，不承诺普适准确率。

可选 `TemporalStage.preparePair` 在端点时隙预取检测，立即消费借用输入，并自行持有异步资源；不运行模型或增加生成计数。缓存按帧身份/时间戳/epoch隔离，reset/close阻止旧检测继续启动模型。两个固定32-byte buffer共64 bytes计入参数资源。检测p50/p95保留完整上传/读回wall成本，预取不会把这些成本删除；held统计只在实际合成保护请求时增加，排除校准/恢复探测。真值、原失败、完整模型与三种尺寸画质门禁见 `scripts/quality/webgpu-scene-structure.mjs` 和 [第二轮任务](../../docs/development/rife-vp9-av1-tasks-2026-11-15.md)。

`sceneCutDetection`默认`planar-preferred`：I4208且颜色元数据明确BT709的VideoFrame直接复制完整coded平面，在visibleRect中稀疏采样并作中心对齐双线性chroma重建。缓存两个网格，最多两个拥有克隆帧的准备请求，一块≤128MiB有界CPU复制缓冲；不改变模型输入/精度。未知颜色、NV12/10bit/HDR或复制失败使用原GPU检测，`gpu`可强制参考。CPU缓冲字节、samplingBackend和fallback计数独立报告，不混入GPU资源。真实VP8解码帧及奇数/720p完整模型检查见`webgpu-scene-planar.mjs`，固定1LSB检测样本门禁不改变模型阈值。历史300秒改善报告分别保留；当前共同源码的短测、相对稳定性及1800秒长期资格见本轮任务清单。

可选 `TemporalStage.synthesizeForCalibration` 为校准及恢复探测提供完整模型入口；非端点相位跨硬切也执行真实 RIFE，避免误测保留原帧的低成本。旧插件可使用 `synthesize` 后备。测量输出归还且不增加播放计数；旧 epoch 的在途输出归还后不继续启动 SR 或后续周期。模型测量不包含保护检测读回，实际播放仍计入检测成本。独立 GPU 合同工装为 `scripts/quality/webgpu-ai-calibration.mjs`，不代替实际视频或长跑。

设备的 `lost` Promise 显式使旧图失败，丢弃并归还在途输出，停止增强计数并改用借用的原始帧。重新启用 AI 需重载媒体会话以取得新设备；不会继续在失效队列上记成功。真实运动/硬切场景的视觉对比由 `scripts/quality/webgpu-ai-motion.mjs` 生成，普通缩放和混帧仅作为标注的比较图。

## 架构

采用**拉取式帧源（Pull-based FrameSource）**设计。呈现循环按时钟时刻 `t` 从后处理链拉取帧，而非推送式滤镜。

```typescript
interface FrameSource {
  frameAt(t: Micros, epoch: number): Promise<PipelineFrame | null>
  submitFrameAt?(t: Micros, epoch: number): Promise<PipelineFrame | null>
  readonly lookaheadFrames: number
  reset(epoch: number): void
  close(): void
}
```

- 插帧器合成 `t` 两侧帧之间相位 `(t - tA) / (tB - tA)` 的画面
- 超分器放大该帧
- passthrough 返回最近的原始帧

详见 `docs/ai/overview.md` 和 `docs/development/phase-7-acceptance.md`。

## 依赖

仅依赖 `@mx-player-max/types`。不得依赖 `renderers`、`core` 或 `strategy`——本包是叶子，由 `core` 组合。

## 公共 API

```typescript
export { createPassthroughSource } from './passthrough'
export type * from './types'
export type { AiModelManifest, ModelPrecision } from './assets/manifest'
export type { FrameBudgetGovernor } from './governor'
```

## RIFE 第二轮全精度优化

RIFE默认转置卷积按 `[outputGroup, ky, kx, inputChannel, vec4]` 上传f32权重，并只遍历有效的stride余数tap。保留完整Practical-RIFE4.25、原输入尺寸和原累加顺序，不改变激活精度。`RifeGraphExecutor.create({ ..., transposedConvolution: 'reference' })`保留原布局参考路径；`'contiguous'`为默认。

新 `RifeExecutionProfile` / `onExecutionProfile` 仅在显式请求时记录CPU建图、bind group、参数写入、提交、fence/map与可用的GPU timestamp。没有timestamp时GPU字段为null。节点工装记录源码/模型/媒体/driver身份，每路径≥100样本并拒绝覆盖旧结果；方法与限制见 [第二轮归因](../../docs/development/rife-round2-profiling.md)。

RIFE提交默认复用CPU参数暂存、精确纹理层数的view及每节点最多两个bind group；完整f32算子与真实输入尺寸保持。`reuseSubmissionResources:false`仅提供相同数学的瞬时资源参考。`parameterBytes`仍表示上传字节，`bindGroups`表示本输出新建native对象，`bindGroupCacheHits`表示复用；`submissionStats`单独记录CPU持有暂存、当前绑定缓存与累计创建量，关闭后持有暂存/缓存为零。队列复制、phase/尺寸变化、源缓存跳过、layer范围和失败恢复有独立合同；实际播放性能与GC归因仍以新源码证据为准。见[实施前登记](../../docs/development/evidence/rife-vp9-av1-2026-11-15/rife-submission-resources-plan-2026-11-28-v5.md)。

Windows Chrome157 / RTX5070的优化候选已通过原完整上游数值门禁，并在65×67、641×359和1280×720真实运动裁剪、phase .125/.5/.875下，对完整输出及f32 flow/mask/features全像素比较，误差均为0。推理热点收益不构成SDK FPS或长期能力承诺；本轮实际播放/画质与回归进度见 [任务清单](../../docs/development/rife-vp9-av1-tasks-2026-11-15.md)。

历史初始平面检测版本在双环境各300秒720p30 RIFE测试中约60FPS，观察期丢帧与低于57FPS窗口为0，尾60秒滚动检测p95最大约0.70/0.73ms。该修订的新720p组合及持续1.25倍速未达57FPS，分别约44.59/34.83FPS与46.41/46.65FPS，原失败保留。后续调度、源缓存及提交资源复用属于其他源码身份，不能继承这些通过或失败作为当前资格；当前实测档位、短窗口、质量边界和各1800秒长期结论统一见[任务清单](../../docs/development/rife-vp9-av1-tasks-2026-11-15.md)。

## 参考

`SpatialStage.reset?(epoch)` receives the same Seek/reset epoch as temporal stages. The WebGPU SR implementation validates epochs before submitting work and releases completed old-epoch output after its fence; reset retains bounded pools. Completed GPU frames waiting in Core are separately discarded on renderer loss so they cannot cross to the replacement device.

- [docs/ai/README.md](../../docs/ai/README.md)
- [docs/decisions/ADR-0003-ai-post-processing.md](../../docs/decisions/ADR-0003-ai-post-processing.md)
