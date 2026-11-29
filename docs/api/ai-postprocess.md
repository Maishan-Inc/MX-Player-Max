# 真实超分与插帧

低层 RT4KSR 执行器新增 `Rt4kSrExecutorOptions.deployConvolution?: 'spatial-pair' | 'reference'`。默认值仅对已折叠模型中实际匹配的五个 24→24 卷积生效；`reference` 强制逐像素。此选项不更改 `Player` 设置、模型、输出大小或 GPU 在途上限。Windows Chrome / RTX 5070 的 [实测范围与限制](../development/sr-deploy-spatial-pair-v8.md) 不代表 Firefox、Safari 或持续 1440p60 已验收。

性能证据（v7，Windows Chrome 158.0.8127.37 / RTX 5070）：[正式默认与参考 GPU 分布](../development/evidence/rife-vp9-av1-2026-11-15/spatial-residual-distribution-v7-layout2/spatial-residual-gpu.png)显示相同输出下的推理时间。另在300秒真实720p30 → 60提交测试中，非隔离默认观察期零丢帧，隔离默认有3个丢帧和4个低于57的窗口；该环境参考为零，因此本修订尚无双环境长期资格。实测均保留真实音频时钟，细目见[配对原始观察](../development/evidence/rife-vp9-av1-2026-11-15/spatial-residual-a-paired-observations-v7.json)。

低层 `RifeGraphExecutor.create()` 的 `residualConvolution?: 'spatial-pair' | 'reference'` 用于等精度对比；默认 `spatial-pair` 仅匹配完整 f32 的 3×3 同源残差卷积。一次 invocation 写相邻两像素，逻辑宽、高、行边界、卷积累加顺序和全部模型节点不变。`reference` 保留原逐像素路径。独立候选在两侧各240稳态参考下，全图GPU pass sum均值约缩短14.5%；这不是SDK提交FPS或长期保证。

2026-11-28 音频补帧修复：共享 Worklet 在当前 epoch 协商每 512 个实际输入消费帧的进度通知，SDK 自动读取权威原子计数并补充音频。视频包被硬容量阻塞时，仅在真实 PCM 消费增长后恢复一次有界前读；没有提高缓冲、解码队列、0.6 AI 预算、50 ms 迟到或任何验收门槛。应用无需新配置，直接使用 `AudioOutputLike.pcmProgressSupported` 时该属性现在也反映共享路径的当前协商状态。失败先行单元已通过，真实媒体与最终源码长期资格尚待验证；旧 v5 隔离组合 14 次欠载和游戏中断保留。

2026-11-22 已采用排队完成延迟下的输出时隙修复：下一相邻网格尚未落后媒体主时钟时继续生成；最近30次完成延迟超过目标周期且该时隙已经落后时，才沿用原预测追赶。两输出排队的wall完成延迟包含先前提交及CPU交付，不能当成单图GPU时间。原0.6预算、50ms、完整模型/尺寸/精度和epoch/释放合同继续生效。独立[同候选采用前证据](../development/evidence/rife-vp9-av1-2026-11-15/queued-slot-candidate-2026-11-22-v1/applicability-supplemented-audit-1795287731741.json)齐备，正式新源码仍需重新建立工程、Chrome、数值/画质、A/B/C和每例1800秒资格。

以下实测只绑定旧source6d0e372b…、demo3f4d8a8e…、Windows Chrome158.0.8127.36 / RTX5070，每环境各1800秒有效AI，完整模型、原0.6预算和50ms迟到规则、真实AudioWorklet/PCM、无循环/操作/降级。旧[报告](../development/evidence/rife-vp9-av1-2026-11-15/source-feature-final-2026-11-22-1795279954773/delivery-final.md)保留所有短窗口和失败；新修订与其他GPU/浏览器分别验证，不能沿用本表资格。

| 输入与实际输出 | 非隔离 / 隔离提交FPS | 资格 |
|---|---:|---|
| 720p30 SRx2 →1440p30 | 29.995095 / 30.000226 | 原双环境长期门槛通过 |
| 720p30 RIFE →720p60，1× | 59.989324 / 60.000444 | 原长期及A固定稳定性通过 |
| 360p30 RIFE＋SR →720p60 | 59.839778 / 59.999459 | 原双环境长期门槛通过，短停顿保留 |
| 720p30 RIFE＋SR →1440p60 | 59.874456 / 59.981458 | 非隔离音频欠载1次失败；隔离通过 |
| 720p30 RIFE →720p60，持续1.25× | 59.226345 / 58.970938 | 原平均门槛通过；持续低速限制保留 |

持续1.25×的两环境分别有107/1767和186/1764个低于57FPS窗口，最长连续低速13.306/68.277秒，平均通过不代表每个窗口稳定60FPS。2320秒素材覆盖2250秒预期消耗并留余量；最终SDK和音频主时钟超过signed32微秒边界，实际消耗按PCM和时钟记录。其余新档位、物理屏幕/扬声器和公开发布资格分别验证。绑定复用仍是独立候选，尚未改变正常SDK。

下方日期化说明保留实现和历史验收过程；当前性能以本表和绑定报告为准。

2026-11-21：SDK 的 RIFE 播放可复用同一不可变 CPU VideoFrame 的共享 encoder 特征，按对象身份、epoch 与原始尺寸隔离，最多保存两份 owner。所有非端点仍计算完整五个 IFBlock，保持原权重、完整尺寸与 f32 数学；没有不可变 CPU 身份的 GPU 输入、完整模型校准和 retained encoder 请求绕过复用。reset、Seek、源替换、尺寸变化、关闭与 GPU 失败清理特征，缓存不关闭借用的 VideoFrame。

低层 `RifeGraphExecutor.create` 与 `WebGpuInterpolationStage` 新增可选 `cacheSourceFeatures?: boolean`，默认允许复用。直接 `RifeSynthesisRequest` 须同时提供 `sourceFrames?: readonly [VideoFrame, VideoFrame]` 和有效 `epoch?: number`；source0/source1 必须是这两个不可变 CPU 帧的上传结果。循环复用的 GPUTexture、canvas 或其他可改写对象不能充当身份。`resetFeatureCache(epoch): void` 显式清理同 epoch 的特征。没有这些字段时仍运行完整图，校准无需添加字段。

`RifeExecutionProfile.passes` 为实际录制 pass，`cachedNodes` 为复用的等价源节点，二者之和为 `graphNodes`；冷/单头/双头命中分别为 155/151/147 个 pass，完整五块推理保持。GPU query 只绑定实录节点。独立 SDK 短测已经达原 B/C 平均门槛，但当前正式共同源码与长期资格仍待验证，不能由纯模型耗时倒算 FPS。

`RifeGraphExecutor` 默认复用每节点对齐的 CPU 参数暂存、按纹理和 arrayLayerCount 匹配的 view，以及每节点最多两组资源完全相同的 bind group。`reuseSubmissionResources: false` 提供数学完全相同的瞬时资源参考路径，只用于独立数值与性能比较；它不关闭源特征缓存或任何模型节点。`queue.writeBuffer` 复制暂存后才提交，两份在途输出有各自参数快照；每次录制清零未用 slot 与 gather lane，尺寸变化、录制/提交失败和关闭会清除绑定缓存。

`RifeExecutionProfile.bindGroups` 现在记录本输出实际新建的 native bind group，`bindGroupCacheHits` 记录复用次数，二者之和为 `passes`。`bindGroupMs` 包含查找与创建的 CPU wall duration。`parameterBytes` 仍为 GPU 上传字节，不能当成 CPU 每帧分配。`submission` 与 `executor.submissionStats` 分别提供 CPU 持有的 `parameterStagingBytes`、累计暂存块分配 `parameterStagingAllocations`、累计 native 对象创建 `bindGroupsCreated/textureViewsCreated` 和当前 `bindGroupCacheEntries`。累计创建量不代表当前活跃对象；CPU 暂存不计入 `diagnostics.gpuResources`，关闭后持有的暂存与绑定缓存为零。当前实现与单元合同已完成，真实 GPU 数值及播放资格仍待新源码验证，不能将减少分配写成已经解决 GC 或掉帧。

2026-11-21正式实现：SDK采用有界GPU提交路径，同时保留一张待呈现输出和一次预取，最多两张模型输出在途。`frameAt`、两个图执行器的`process`及stage的`synthesize/process`继续等待真实完成；可选的`submitFrameAt`、`processQueued`和`synthesizeQueued`才提前返回带`completion?: Promise<void>`的句柄。没有提交hook的既有插件继续调用原接口。直接使用排队接口的应用须自行限制在途输出，等待completion后重新检查媒体时钟与epoch，再呈现或释放；SDK仍使用原50ms迟到阈值。

组合中的RIFE中间纹理在最终SR完成消费后归还。GPU完成拒绝会停止AI、回退普通帧并以`RENDERER_AI_PIPELINE_FAILED`报告；晚到或旧epoch输出等待完成后释放。暂停与开关切换也等待晚到句柄的GPU完成，避免在旧任务仍运行时重新校准。增强和插帧计数只在活跃管线完成后增加；已失败或旧epoch的完成不算新增增强。

`diagnostics.gpuCompletions`包含累计`submittedGpuOutputs/completedGpuOutputs/rejectedGpuOutputs/inFlightGpuOutputs/maximumInFlightGpuOutputs`。完成账包含已经失效的工作，reset不清除在途账；这些数字只度量带completion的模型输出，与`presentedEnhancedFrames`和renderer成功提交分别记录。实际绘制完成由独立验收工装观察GPU render command fence，产品API没有全局测试probe；它仍不能测量物理屏幕扫描。输出生成p50/p95包含端点路径成本与有界排队至实际completion的等待，不是纯GPU推理时间。

RIFE默认`transposedConvolution: 'contiguous'`进一步采用已验证的4×4、stride2且输入通道整除4的余数调度；完整f32、权重、累加顺序与输出语义保持。显式`'reference'`仍运行原完整参考路径，其他节点保留既有通用调度。开启`onProfile/onExecutionProfile`时，`processQueued`仍等待真实完成，保护共享query与完成计时。独立候选B/C短测已达原门槛，正式新源码的共同数值、实际媒体和1800秒资格仍须重新验证，见[任务清单](../development/rife-vp9-av1-tasks-2026-11-15.md)。

2026-11-21边界加固：`SharedPcmRingBuffer.write(input, epoch)`固定活跃epoch并拒绝旧epoch写入；reset存储分配失败返回`AUDIO_OPERATION_FAILED`，保留旧descriptor和PCM。Worklet在1.25倍速请求跨过初始快照时可使用新发布样本。AI循环释放已经完成的空预取结果，让下一次唤醒重新读取当前时隙；仍使用原4ms/rAF唤醒、单个read与保留帧、音频主时钟和50ms迟到阈值。修复有独立失败优先及生命周期回归，实际播放与长期资格按新源码独立验证。

2026-11-21共享音频修复：SAB消费者原子减去实际消费量，保留并发生产者发布的新样本；reset使用新暂停descriptor隔离在途旧quantum。SDK自动重新初始化Worklet，不需要应用改动。直接使用`SharedPcmRingBuffer`时，reset后须重新取得descriptor并发送`shared-init`。原缓冲、启动、音频主时钟、50ms迟到、模型/精度/尺寸与AI预算保持，旧Chrome158 VP9音频欠载失败保留，修复后的实际短测及长期资格独立判定。

非隔离自定义音频在当前Worklet支持实际样本进度时，约每512输入样本推进PCM主时钟，完整块ACK独立释放消息槽。Core可提前交接已held的连续兼容PCM，最多60ms一组；旧自定义Worklet无握手维持原块，SAB维持ring。没有等待新增PCM，也不改变150ms启动、8消息、500ms低水位、2秒上限、50ms视频迟到或AI预算。220ms主线程停顿的独立真实Worklet对照证明候选有更长已交接覆盖；自然短测不替代生产最终修订的1800秒资格，原电影与长期欠载失败保留。

RT4KSR x2 和 Practical-RIFE 4.25 位于自定义路径的视频解码与 WebGPU 渲染之间，消费统一的视频帧；解码候选按实际能力和审查门禁选择。先插帧，再超分；字幕独立覆盖。原生 HTMLVideo 路径不运行 AI。

2026-11-15第二轮默认RIFE转置卷积已改用全精度连续tap权重布局，完整模型、尺寸、累加次序和阶段配置保持。直接使用postprocess图执行器时可通过 `transposedConvolution: 'reference'` 运行原布局完整f32参考，`'contiguous'`为默认。可选 `onExecutionProfile` 提供显式插桩，普通SDK播放不启用；GPU timestamp不可用时GPU耗时字段为null。相关门禁和本轮尚待验证的实际FPS/长期能力见 [第二轮任务](../development/rife-vp9-av1-tasks-2026-11-15.md)。

```ts
import { MXPlayer } from '@mx-player-max/sdk'

const player = new MXPlayer({
  target: document.querySelector<HTMLElement>('#player')!,
  source: { kind: 'file', file: selectedFile },
  intent: 'ai-enhance',
  customVideo: { renderer: 'webgpu', maxDecodedFrames: 12 },
  aiModelBaseUrl: new URL('/models/', location.href).href,
  aiPostProcess: {
    interpolation: 'auto', superResolution: 'x2', maxTier: 'high',
    frameBudgetRatio: 0.8, allowDegradation: true,
  },
})
await player.ready
await player.play()
await player.setAiPostProcess({ interpolation: false })
await player.setAiPostProcess({ superResolution: false })
await player.setAiPostProcess({ interpolation: true, superResolution: true })
// 页面退出时释放 Worker、解码器、AudioWorklet、GPU 池与模型 buffer。
player.destroy()
```

模型根目录下必须提供 `weights/rt4ksr/rt4ksr_x2.mxai` 与 `weights/rife/rife_v4.25.mxai`。首次启用才下载对应模型，校验 manifest 的 SHA-256 后解析和上传。模型未配置、下载失败或哈希不符都不会变成普通缩放。原始权重及许可证审查状态见 [资产说明](../ai/assets-and-licensing.md)。

| 配置 | 行为 |
|---|---|
| `interpolation: off` | 使用原始媒体帧，不运行 RIFE |
| `interpolation: auto` | 目标为源 FPS 的两倍，上限 60；24→48、30→60 |
| `target-60` / `target-120` | 按音频主时钟规划 60 / 120 个输出时隙；不足的 GPU 性能会丢时隙，配置不保证实际 FPS |
| `superResolution: auto` / `x2` | 当前均使用完整 RT4KSR x2 图；没有小模型或普通缩放分支 |
| `sceneCutProtection` | 默认 `conservative`；广泛色彩突变时保留前一源帧，`off` 始终运行未保护的完整 RIFE |
| `sceneCutDetection` | 默认 `planar-preferred`；已验证的I4208/BT709帧直接复制平面进行稀疏检测，其余输入或复制失败使用GPU；`gpu`保留检测参考路径 |
| `frameBudgetRatio` | 默认 0.6，范围 `(0, 1]`；AI 平均输出成本预算为 `1000 / FPS × ratio` |
| `allowDegradation` | 默认 true；真实校准超预算时依次减少阶段。false 保持请求的真实 AI，仍报告超预算，并保留故障回退 |
| `maxTier` | high/medium/ultra 当前采用相同的完整模型；low 保留 SR，禁止 RIFE；off 禁止 AI |

校准先排除模型加载、首次编译与三个预热周期，再测量七个完整节奏周期。周期包含原始端点和真正的 RIFE 中间帧；不会把端点重新做一次插帧。组合超预算时实际测量 SR 单项，按源 FPS 的预算选择它。运行时以 30 帧平均成本治理，超出 85% 预算则降档。较低档位每五秒实际探测下一档；探测成本持续低于 50% 预算十秒、且满足 30 秒恢复冷却才恢复。Seek 冻结治理，到 Seek 完成/播放恢复后解冻。用户关闭的阶段不会被恢复打开。

校准和恢复探测的非端点相位始终运行完整模型，绕过切镜头保护。`TemporalStage.synthesizeForCalibration(a,b,phase,epoch)` 是可选插件合同；有播放保护或跳过模型的阶段应提供该入口，没有额外保护的插件继续使用 `synthesize`。两种入口使用相同尺寸、模型、phase 和 epoch 校验，测量输出归还后不会增加播放增强/插帧计数。Seek、关闭或设备丢失会在在途阶段完成后停止旧校准，不再启动后续 SR 或测量周期。完整模型校准不包含切镜头检测读回；实际播放的检测成本仍计入运行时预算及真实视频验收。

`setAiPostProcess()` 排队执行；模型加载、校准或切换期间暂停呈现并等待在途 GPU 结果归还，恢复原先的播放意图。Seek/reset 提升 epoch，旧结果会被丢弃和释放。借用的解码帧与链拥有的 GPU 输出使用不同生命周期；RIFE 输出被 SR 替换后，在最终消费completion完成时归还池。

SR 单项优先预取下一解码源帧，呈现回调抖动时保留仍可显示的源帧；落后超过一个输出时隙才按媒体主时钟追赶。追赶边界向上取整以匹配容器舍入的 PTS。50 ms 迟到阈值、实际模型与音频主时钟保持不变。

启用任一AI阶段时，Core以可取消的4ms唤醒与rAF竞速，使已经完成的输出继续按媒体主时钟等待、提交或丢弃。两种回调只触发一次有界tick；暂停、Seek/reset与关闭取消旧回调，阶段全部关闭时停止额外唤醒。模型尺寸、60FPS门槛和50ms迟到阈值保持原值；此调度修复不保证GPU吞吐或消除音频欠载，实测与长期资格分别记录。

切镜头保护在实际输入纹理上采样32×18点；完整RIFE和RT4KSR输入尺寸保持原样。保留原RGB差/广泛变化/色差阈值，灰度分支额外要求中央24×14网格在±4×2采样位移内的最大亮度相关性低于0.35。平坦无彩色端点，以及相关性≥0.95且无彩色delta≤0.05的曝光变化避免直接判切。保护在中间时隙借用A并保留原PTS，不计真实插帧；后续真实SR独立计增强。`sceneCutProtection: 'off'`始终运行完整模型。

`diagnostics.sceneCut`提供`detectedPairs/heldSynthesisRequests/sampledPairs/detectionP50Ms/detectionP95Ms`，排除完整模型校准/恢复探测。`sampledPairs`包含端点预取完成的检测；detected/held只在实际保护合成请求时增加，不能代替已呈现或真实生成帧。最近240次成功检测保留完整上传/读回wall成本；预取不删除计时。可选`TemporalStage.preparePair(a,b,epoch)`在端点提前检测、同步消费借用输入，异步阶段自行持有资源；不运行RIFE。帧身份/PTS/epoch缓存与reset/close使旧检测不能启动旧模型。两个固定32-byte检测buffer共64 bytes计入`parametersBytes`。

均匀灰场硬切、切到空白与全屏闪光仍有双帧歧义；超出有限采样位移的快速运动可能误判。保护保留A至下一源PTS，无法推断区间内真实切换时刻。三种尺寸解析真值已测PSNR、局部8×8亮度SSIM和区域误差，自然视频只报告可复现观察；这些分数不是普适质量通过。检测成本计入实际播放预算，档位/FPS仍需整机测试。

I420平面检测仅接受明确BT709 matrix/primaries/transfer和fullRange的8-bit输入；完整coded平面复制后，在visibleRect中采样32×18，chroma用中心对齐双线性重建，模型仍使用原完整纹理。最多两个准备中的帧对，克隆帧自行关闭；两张采样网格按原VideoFrame身份/PTS/epoch缓存，reset/close释放旧工作。复制失败只禁用本会话的平面检测并回退GPU，不修改RIFE/精度或渲染器。`samplingBackend/cpuReadbackBytes/planarFallbacks`在sceneCut诊断中记录选择、实际CPU字节缓冲和失败次数；数字网格有效载荷约27KiB，不是实测JS对象内存。NV12、10-bit、HDR与不完整颜色元数据继续使用GPU，不从I420检测推断这些格式已验收。当前Chrome像素门禁允许检测样本与实际模型GPU上传相差最多1LSB；它不改变任何现有完整模型误差门槛。共同修订SDK双环境300秒固定绝对条件通过；隔离相对改善条件因新增丢帧/低速窗口而失败，原判定保留。新720p组合与持续1.25倍速仍未达57FPS，长期状态见[第二轮任务清单](../development/rife-vp9-av1-tasks-2026-11-15.md)。

读取 `player.playback.ai` 获取两个阶段的 `available/enabled/unavailableReason` 与 `tier`。`diagnostics` 包含加载/校准/就绪/降级/失败状态、目标 FPS、最近两秒实际呈现 FPS、真正的 GPU 增强与 RIFE 生成数量、已呈现 GPU 增强数量、输入/输出纹理尺寸、输出生成 p50/p95、预算和降级原因。p50/p95 包含端点路径成本；独立模型推理计时见性能报告。`gpuResourceBytes` 是实际分配的纹理与 buffer 大小计算，包含权重、激活、输出和上传缓存，不是驱动实测显存。

`diagnostics.gpuResources` 分别提供 `weightsBytes/activationsBytes/outputsBytes/uploadsBytes/parametersBytes`，按实际分配的纹理格式、尺寸和 buffer.size 计算，包含原始和打包权重。它不包含驱动内部开销，也不代替全卡遥测或进程显存实测。

| 故障 | 稳定错误码 / 状态 |
|---|---|
| 非 WebGPU 自定义路径或能力不满足 | `RENDERER_AI_UNSUPPORTED`，阶段不可用 |
| 模型未配置、HTTP/加载失败 | `RENDERER_AI_MODEL_LOAD_FAILED` |
| 模型 SHA-256 不符 | `RENDERER_AI_MODEL_HASH_MISMATCH` |
| 图初始化或执行失败 | `RENDERER_AI_PIPELINE_FAILED`，failed |
| 实际 GPU 设备丢失 | `RENDERER_AI_PIPELINE_FAILED`，failed / `ai-device-lost` |

设备丢失后旧图停止推理和增强计数，在途输出被丢弃并归还，普通解码/音频可以继续由 renderer 的恢复路径呈现。重新启用 AI 须重载媒体会话以取得新设备；不能在失效队列上继续记成功。

音频内容使用实际 AudioWorklet 消费的 PCM 主时钟；无音频才使用媒体墙钟。倍速修改媒体时隙跨度，不提高物理显示刷新率。`videopresentation` 是成功提交到 renderer 的事件，headless FPS 与内部提交漂移都不等于物理屏幕扫描或扬声器测量。120 FPS 的硬件与显示限制必须单独验证。

`enhancedFrames`记录生成数量，`presentedEnhancedFrames`记录成功提交的GPU增强帧数量。首个增强帧时延以首次成功呈现为准，不能用生成计数提前结束等待。

2026-11-15第二轮增加实际canvas像素门禁后，发现旧WebGPU呈现shader使用保留字`filter`、GPU输入未写呈现uniform，以及Y方向错误。现已修复并在初始化等待shader/resource验证，GPU和VideoFrame共享裁剪/滤镜/旋转/fit参数。原c917/d09b/79ca报告及计数原样保留，但不作为有效画面播放的最终长期资格；当前修订的短测和1800秒状态以[第二轮任务](../development/rife-vp9-av1-tasks-2026-11-15.md)为准。模型独立数值证据与renderer呈现资格分别判定。

验收工具的`firstPcmMs`为首次观察到真实AudioWorklet消费ack的时延，受ack批次及rAF采样影响；它不是物理扬声器首音时间。SDK播放工装现在收集有界异步GPU验证错误，发生错误不能仅靠提交计数通过。

Seek/reset 同时传播到 temporal 与可选 `SpatialStage.reset(epoch)`；WebGPU SR 在提交前和 fence 后检查 epoch，过期输出归还池。renderer 丢失/重建时，Core 还释放已完成但尚在等待显示时隙的旧 GPU 输出，并取消旧读取；恢复只在仍请求播放且未 Seek 时重新启动，用户暂停不会被恢复覆盖。

Opus解码保留并校验来源包时间戳，PCM按累计样本时间线处理重叠与间隙，避免Chrome自行连续生成的AudioData时间戳掩盖长期漂移。1ms内的容器取整误差吸收，重叠按样本裁剪，1秒以内的间隙填静音；更大间隙返回 `WEBCODECS_AUDIO_DATA_INVALID` 并要求重置媒体epoch。仅支持已验证的单/双声道配置。

自定义音频只支持单声道/双声道，原始5.1 AAC电影不能在当前AI路径播放，可切回原生播放。MP4的AAC-LC轨道以AudioSpecificConfig中的布局为准，视频平均源FPS从有效`stts`时间表读取；合法零时长尾样本保留，但不增加平均帧率。逐帧插值始终使用实际PTS。

音频EOF通过有序Worklet通知与正常欠载区分。实际PCM耗尽后，若视频尚未结束，AudioContext继续计时静音视频尾段，真实PCM消费计数不再增加；不把尾段时间当作新增PCM吞吐。Seek、源替换和reset清除终止状态，暂停与倍速继续使用同一主时钟。

Seek裁剪首PCM块后，若MessagePort槽已满但不足原150ms启动缓冲，播放请求允许使用已有decoder holdback补足；held块与在途decode总数受原`maxDecodeQueueSize`约束。启动阈值、MessagePort容量和最大缓冲不变，暂停不触发补充。

AudioDecoder dequeue早于PCM输出时仍保留压缩包预留，直至当前epoch的AudioData到达；decoder专用preroll完全消耗且不产生输出时通过可选`onSkippedPacket(epoch)`释放预留。reset/flush/close清空预留，旧epoch输出不会减少新epoch计数。

Windows Chrome 的实测档位、限制、长跑与启动方法见 [AI 验收报告](../development/ai-usability-acceptance-2026-11-14.md)。

2026-11-15，c917d284历史报告曾通过原提交计数门槛：720p30超分x2约29.98–29.99FPS，720p30插帧约59.25–59.81FPS，360p30组合输出720p约59.80–59.86FPS。后续真实canvas像素检查发现该修订renderer的黑画面问题，因此这些原始报告保留，但不能作为有效画面播放的长期资格。对应模型数值和profile只证明各自修订的输出与计时，不与后续修订拼接为通过。

当前共同源码`2f5e347c`已通过真实像素、完整模型和原三档双环境短测。用户明确恢复后，720p SR和RIFE双环境各1800秒原能力资格共4组完成，隔离组的全部低速窗口和丢帧保留。非隔离360p组合在部分观察中出现真实AudioWorklet underrun，原队列failed；隔离组合未执行，原六组资格仍4/6。完整720p组合输出1440p60和持续1.25倍速RIFE仍低于57FPS。超过signed32微秒的2200秒Seek双环境独立短测通过整段倍率/epoch/PCM/漂移合同，但其约45.75/46.21FPS性能失败保持。身份与范围见[恢复证据](../development/rife-vp9-av1-resume-evidence-2026-11-16.md)。短暂倍率操作不代表持续性能；其他尺寸与120FPS失败见[可用范围](../ai/feasibility.md)，配置目标不保证硬件吞吐。

仓库内可直接运行的 SDK 示例是 `apps/demo/src/ai-acceptance.ts`：启动本地生产预览后访问 `http://127.0.0.1:4173/?aiAcceptance=video&mode=both&sample=/ai-media/motion-640x360-30.webm&target=60&budget=0.8&ui=true&surface=output`，点击 Start。它直接创建 SDK，并运行解封装、解码、PCM、两项 AI、字幕和 UI；不依赖 React 页面。示例使用项目内已生成的运动媒体，适合重现验收。实际打开任意用户本地文件使用演示站正常入口或前面的 `source: { kind: 'file', file }` API。
