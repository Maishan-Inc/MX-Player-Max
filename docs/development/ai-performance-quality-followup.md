# 测试完成后继续开发：Windows Chrome AI 性能与画质

恢复日期：2026-11-15（Asia/Hong_Kong）。

原聊天：`01a1d991-9ede-76a2-8372-907d82680419`。

保留的目标记录：**完成测试后继续开发**。用户选择优先优化Windows Chrome的AI性能与画质；按 [超分与插帧任务清单](ai-super-resolution-interpolation-tasks.md) 的完成条件，本轮开发与验收已完成，目标、旧失败及全过程继续保留。

最终状态（2026-11-15 12:24）：源码c917d284的六组各1800秒有效AI长跑6/6通过。SR非隔离/隔离29.993957/29.979125FPS，RIFE59.810013/59.252436FPS，360p组合59.858544/59.802046FPS；全部音频underrun/overflow和renderer fallback为零。原隔离SR失败及18组边界中的12个性能失败不改判。测试driver正常退出，Chrome/Node/Vite和4189端口已退出，用户浏览器保持运行。最终 [验收报告](ai-usability-acceptance-2026-11-14.md)、[证据清单](evidence/ai-usability-2026-11-14/calibration-delivery-manifest-2026-11-15T04-21-58.747Z.json) 和 [退出记录](evidence/ai-usability-2026-11-14/calibration-process-cleanup-2026-11-15.json) 完成T07/T08/T09。下文的“当前”“待执行”和active状态均对应其历史记录时点。

## 当前测试的接续

11:51：c917d284 已5/6最终通过，非隔离360p组合为59.858544FPS、有效1800.509秒、108055次SR/53803个真实中间帧、音频0/0，GPU固定200.10MB、renderer丢帧1。最后隔离组合已开始；[五组分析](evidence/ai-usability-2026-11-14/calibration-ai-longruns-2026-11-15-analysis-2026-11-15T03-51-17.427Z.json) 和 [资源/区间复核](evidence/ai-usability-2026-11-14/calibration-longrun-audit-2026-11-15T03-51-17.433Z.json) 已保存。等待最后最终报告，再做完整一致性检查、文档交付和进程退出确认，目标active。

11:22：c917d284 已4/6最终通过，隔离RIFE为59.252436FPS、有效1800.678秒、53581个真实中间帧、音频0/0；GPU输出池有界且尾段固定。91个renderer丢帧、末尾不足6秒52.62FPS、检测p95升至15.81ms均保留，不修改原判定或称全时段60FPS。短暂1.25倍速RIFE实测约36–39FPS，非该倍速持续支持承诺。非隔离360p组合已开始，隔离组合待执行；[当前分析](evidence/ai-usability-2026-11-14/calibration-ai-longruns-2026-11-15-analysis-2026-11-15T03-21-21.567Z.json)。目标active，源码冻结。

10:51：c917d284 已3/6最终通过，新增非隔离RIFE为59.810013FPS、有效1800.147秒、53751个真实中间帧、音频0/0。GPU569.20–572.89MB；增量为一个输出纹理、其他分类固定，尾段无继续增长，31个renderer丢帧保留。隔离RIFE已开始，组合两组待执行。最新 [三组分析](evidence/ai-usability-2026-11-14/calibration-ai-longruns-2026-11-15-analysis-2026-11-15T02-51-11.317Z.json) 与 [独立复核](evidence/ai-usability-2026-11-14/calibration-longrun-audit-2026-11-15T02-51-11.341Z.json) 绑定同一源码/模型，不混拼旧版本。继续等待原矩阵，目标active。

10:21 更新：c917d284 两组 SR 已全部最终通过；隔离组有效 1801.014 秒、29.979125 FPS，零音频 underrun/overflow、GPU 分配固定94.32 MB，原门槛不变。额外浏览器事件所在 90–180 秒窗口平均29.9988 FPS、最小29.1829，零新增renderer丢帧；完整曲线和竞争事件均保留。当前2/6通过，非隔离RIFE已开始。见 [当前分析](evidence/ai-usability-2026-11-14/calibration-ai-longruns-2026-11-15-analysis-2026-11-15T02-21-11.904Z.json) 与 [区间复核](evidence/ai-usability-2026-11-14/calibration-longrun-audit-2026-11-15T02-21-11.899Z.json)。其余四组继续原矩阵，源码不改、GPU不并行、目标active。

最新状态（2026-11-15 09:53）：当前冻结修订 c917d284 的六组长跑已完成首组，非隔离 SR 最终通过（有效 AI 1800.920 秒、29.993957 FPS、PCM 99.985718%、音频 0/0、renderer 丢帧 9），隔离 SR 正在运行。见 [首组分析](evidence/ai-usability-2026-11-14/calibration-ai-longruns-2026-11-15-analysis-2026-11-15T01-50-55.710Z.json)。09:52 状态查询误启动默认回归已立即停止；短暂重叠浏览器负载、进程退出和源码复核保留于 [事件记录](evidence/ai-usability-2026-11-14/calibration-monitor-overlap-2026-11-15.json)。后续使用包装脚本的 `-TaskCommand` 参数，继续观察同一长测，不额外启动 GPU 测试或重建。下文旧版本结果保留为历史，T08/T09 与目标保持 active。

恢复时确认原测试 Node 进程仍存活，正在执行 `final-ai-longruns-2026-11-15` 的六组串行长跑。继续观察该进程与对应报告，不重复启动相同矩阵。

本轮源码保持 `8b47dacdbda4800c9b3a3f72b3a3fb65a0dcbe17c3249a3a25276e82d05251be`。运行过程中不修改参与指纹计算的源码、测试或包文档，也不重建正在提供给测试的演示站。分析报告与本文件不参与该源码指纹。

2026-11-15 01:26 的检查结果：

| 模式 | 环境 | 完成状态 | 提交 FPS | 有效 AI 秒数 |
|---|---|---|---:|---:|
| 720p30 SR x2 | 非隔离 | 通过 | 29.9739 | 1801.009 |
| 720p30 SR x2 | 隔离 | 失败，原门槛 28.5000 FPS | 28.3199 | 1800.377 |
| 720p30 RIFE 60 | 非隔离 | 执行中 | 待最终报告 | 385.796，进度值 |
| 720p30 RIFE 60 | 隔离 | 待执行 | — | — |
| 360p30 组合 60 | 非隔离 | 待执行 | — | — |
| 360p30 组合 60 | 隔离 | 待执行 | — | — |

完成状态只根据最终 JSON 的 `validation` 判断；进度文件不代表通过。派生分析见 [恢复时的长跑分析](evidence/ai-usability-2026-11-14/resume-longrun-analysis-2026-11-14T17-26-05.649Z.json)。原始报告和失败记录继续保留。

01:51 更新：非隔离 RIFE 已通过完整长跑，有效 AI 1800.472 秒、59.9041 FPS、54159 个真实中间帧，实际 PCM 实时率 99.9950%，零 underrun/overflow、零渲染器回退；Seek 29 ms、关闭再开启 278 ms，源码首尾均为 8b47dacd。隔离 RIFE 已开始，组合两组待执行。目前三组结束、两组通过、一组失败。最新 [长跑分析](evidence/ai-usability-2026-11-14/resume-longrun-analysis-2026-11-14T17-50-53.267Z.json) 与 [正式验收进度](ai-usability-acceptance-2026-11-14.md) 记录当前状态；上方表格保留为恢复时点的快照。

02:20 更新：隔离 RIFE 完整长跑通过，有效 1800.174 秒、59.8593 FPS、54128 个真实中间帧、PCM 99.9638%，零音频 underrun/overflow、零渲染器回退。Seek 36 ms，关闭再开启 286 ms。四组已结束、三组通过、一组失败；非隔离 360p 组合开始，隔离组合待执行。最新 [分析](evidence/ai-usability-2026-11-14/resume-longrun-analysis-2026-11-14T18-20-11.070Z.json) 保留原判定，原测试进程继续运行，源码与构建仍保持 8b47dacd。

## 已获得的诊断与下一步

09:21 更新：Sintel 六组 40 秒全部通过，SR 约 24 FPS、RIFE/组合 auto48 约 48 FPS、PCM 约实时、零音频 underrun/overflow，源码/模型一致。见 [电影分析](evidence/ai-usability-2026-11-14/calibration-sintel-2026-11-15-analysis-2026-11-15T01-20-57.250Z.json)。自动 driver 已于 09:20 进入 `calibration-ai-longruns-2026-11-15`，Node PID 47496，driver PID 56580；仍使用 session 91394 观察，不能启动第二个 GPU 工装或修改冻结源码。当前六组长测没有最终通过记录，目标保持活动状态。

09:18 更新：18 组 30 秒性能边界完整结束，6 通过/12 未达原性能门槛，无运行错误、源码一致。1080p→4K SR、奇数尺寸 SR/RIFE 通过；720p24→60、1080p RIFE、720p/1080p 组合和两个 120 FPS 模式均未达标。部分强制高负载模式各观察到一次音频 underrun，未记为支持；完整表和 [分析](evidence/ai-usability-2026-11-14/calibration-performance-boundaries-2026-11-15-analysis-2026-11-15T01-17-21.904Z.json) 已写入正式报告。当前 Sintel 六组在运行，之后自动进入既定三档六组长跑。源码继续冻结为 c917d284，不追加 GPU 测试或重建。

09:07 更新：`c917d284` 六组 120 秒带操作视频全部通过，SR 30.1963/30.1943、RIFE 58.7375/58.7844、组合 59.7195/59.7334 FPS。全曲线零音频 underrun/overflow、零 renderer fallback，RIFE 有 4–5 个 renderer 丢帧，其他模式为 0。Seek 21–26 ms，开关 66–276 ms，首帧/首增强及内部提交偏差均已记录；见 [最终短测分析](evidence/ai-usability-2026-11-14/calibration-principal-video-2026-11-15-analysis-2026-11-15T01-06-33.644Z.json)。`.release-tmp/chrome-windows/calibration-remaining-acceptance.mjs` 在该矩阵完整通过并退出后开始串行 18 组边界，随后 Sintel 六组与六组长跑；不能重复启动 GPU 测试。继续沿用冻结源码，原长跑失败保留。

08:52 更新：`6c194096` 六组 120 秒带操作实际视频短测全部通过，测试 Node/Chrome/Vite 已退出。SR 非隔离/隔离 30.1947/30.1941 FPS；RIFE 58.7410/58.8069 FPS；360p 组合 59.7084/59.7321 FPS，PCM 约实时且全曲线零 underrun/overflow。最终 [短测分析](evidence/ai-usability-2026-11-14/resume-principal-video-2026-11-15-analysis-2026-11-15T00-49-00.464Z.json) 保留原判定。该短测不能替代原隔离 SR 的长跑失败重测。

随后已补齐跨硬切校准边界：原实现的三项回归分别复现完整模型零调用、组合误选高档与恢复探测跳过模型。新增可选 `TemporalStage.synthesizeForCalibration`，校准/恢复测量绕过保护且保留旧插件后备；epoch 变化后归还在途结果，不继续旧 SR 或后续周期。正常播放保护及检测预算保留。29 项相关回归、813 项全仓单元、25 项质量脚本、全仓类型/构建及真实 GPU 校准等价性通过，源码冻结为 `c917d28410df05d8068942576365515f773a008ab0ebbea5ed63e218a4f05880`；Chrome AI 回归、最终视频/边界/长跑继续执行。新的保护统计排除完整模型校准/恢复探测；下方历史描述仅代表当时修订。原始失败保留在 `full-model-calibration-before-2026-11-15.log`。

08:34 已进入生产的后续修订为 6c194096，源码身份见 [记录](evidence/ai-usability-2026-11-14/resume-source-identity-2026-11-15.json)。SR 保留下一源帧的 4 项边界测试中原行为 3 失败，修复后全通过；真实 RenderLoop 的抖动合同原为 19.5526 FPS，修复后通过 28.5 门槛并释放全部输出。保守切镜头保护和 reset 传播已实现，806 单元、25 质量脚本、16 Chrome AI 回归、全仓类型/构建通过；数字门禁、模型尺寸边界与真正的切镜头/SR 图像工装也通过。

新画质工装的普通运动输出和保护关闭时完整 RIFE 逐像素一致；硬切背景平均 RGB 误差 20.6897→0，明确保留 A，不增加真实中间帧；随后真实 SR 和独立 SR 完全一致。新 SDK 回归验证两种音频 transport 下保护/禁用配置、Seek 统计、RIFE 设备丢失、UI/并发开关及故障恢复。原始日志为 `resume-scene-cut-quality-2026-11-15.log`、`resume-chrome-ai-2026-11-15.log` 等；6c194096 的实际调度对比与完整播放/长测仍待完成。

原版本新增的 60 秒逐帧基线中，非隔离 29.3710 FPS、预热后 40 次源时间间隔跳过；隔离 30.0097 FPS、0 次跳过。这次短测没有复现原隔离长测失败，不能据此称隔离问题已排除。rAF 约 144 Hz；采集脚本自身也有包装/监听开销。见 [真实时间戳基线](evidence/ai-usability-2026-11-14/resume-cadence-trace-analysis-2026-11-15T00-23-10.573Z.json)，待用相同采集逻辑比较新修订，并完成无采集包装的长测。

08:36 相同逐帧采集逻辑的新修订对比完成：非隔离 SR 30.0054 FPS、预热后 0 次源间隔跳过，原非隔离为 29.3710 FPS/40 次；隔离 30.0026 FPS/0 次，原短测 30.0097 FPS/0 次。两组真实 PCM 约实时，无采集记录溢出，源码首尾均为 6c194096。见 [修复后时间戳分析](evidence/ai-usability-2026-11-14/resume-cadence-trace-analysis-2026-11-15T00-36-11.783Z.json)。这证明当前短测的节奏改善，不代替原隔离长测失败的重跑。原门槛不变，开始六组每组 120 秒、包含操作的实际视频矩阵 `resume-principal-video-2026-11-15`；完成后再验证边界和六组 30 分钟长测。

08:14 原矩阵全部结束：核对 PID 35516/40592/30536 均已退出和六个最终 JSON，源码首尾均为 8b47dacd。非隔离/隔离组合分别通过 59.9412/59.9551 FPS、有效 AI 1800.418/1800.301 秒。总计 5 通过、1 失败，原隔离 SR 28.3199 FPS 的失败不变。见 [完整分析](evidence/ai-usability-2026-11-14/resume-longrun-analysis-2026-11-15T00-14-28.674Z.json)。源码冻结等待结束，开始原生产构建的逐帧 rAF/PTS 基线与后续实现。

08:15 临时切镜头检测器在实际 Chrome/RTX 5070 上通过 13 项 CPU/GPU 指标对比，最大指标误差门槛 2e-6，无 GPU/控制台错误；100 次预热后采样的读回路径 p50/p95 为 3/4 ms，两固定 buffer 合计 32 bytes，关闭后为 0。见 [真实 GPU 候选验证](evidence/ai-usability-2026-11-14/resume-scene-gpu-2026-11-15T00-14-43.681Z.json)。这是临时检测器自身的正确性/成本，尚未接入 SDK、修正实际 RIFE 输出或通过整机播放预算；不能忽略每对帧一次的读回开销。

隔离 SR 的中段五分钟窗口约 27.27–27.35 FPS，完整模型推理中位数仍约 7.7 ms、p95 约 9.0 ms，PCM 实时率约 99.99%，没有 underrun/overflow。其 rAF 长期约 56.7 Hz，非隔离约 200 Hz；不能直接用 rAF 频率代替提交帧率，也不能仅据相关性断言失败来自刷新、音频 transport 或显卡竞争。

项目内临时探针使用实际 `AiPipeline` 和 `CustomRenderLoop`、虚拟音频时钟及固定模拟成本。在均匀 56.7/60/120/144/200 Hz 下尚未复现跳帧。因此后续应覆盖刷新抖动、GPU Promise 完成与 rAF 相位、解码队列补充时机，以及真实逐帧时间戳；不要只改均匀刷新逻辑就宣称修复。探针没有真实 GPU/解码/PCM，不是性能验收结果。

01:31 更新：刷新抖动探针已复现可以独立修正的源帧跳过。7.7 ms 模拟推理、2.667 ms 音频时钟粒度、回调间隔周期 `[8,8,8,47]` ms 时，原代码为 19.5657 FPS、跳过 625 个源帧；内存中的候选改动改为优先预取下一源帧，在落后超过一个输出时隙时才按媒体时钟追赶，结果为 29.9985 FPS、零跳过。均匀刷新各组维持约 30 FPS，其他抖动组也有改善；20 ms 音频粒度的极端组仍有真实迟到丢帧，保留 50 ms 门槛。全部模拟生成的 GPU 帧在关闭并等待完成后释放。

候选仅由 esbuild 在内存中替换用于探针，未修改仓库源码或当前演示站。首尾指纹仍为 8b47dacd。结果与边界见 [候选对比证据](evidence/ai-usability-2026-11-14/resume-cadence-candidate-2026-11-14T17-30-55.766Z.json)。这证明一个调度用例的问题与候选改善，不证明隔离 SR 实机长跑已修复；真实 rAF/解码/呈现逐帧记录仍待矩阵结束后补测。

01:39 边界补测：候选在追赶下限使用 `Math.ceil(mediaTime - step)`，避免 30 FPS 分数周期落在已舍入的源时间戳前一个小数位，从而额外回退一整帧。原实现的延迟回调用例选择 66667 μs，跳过仍可显示的 33333 μs；候选选择 33333 μs。500000 μs 主时钟的追赶用例选择 466667 μs，并维持原 50000 μs 迟到门槛。Seek 后旧 epoch 被丢弃，源节奏重新开始。三个纯合同检查和所有模拟输出的最终释放均通过，首尾源码不变；最新 [边界与抖动证据](evidence/ai-usability-2026-11-14/resume-cadence-candidate-2026-11-14T17-38-55.948Z.json) 保留了原实现失败和候选通过两组结果。

GPU 热点采样检查：`rife-node-profile.json` 绑定旧指纹 e3a292a6，`specialized-profile.json` 绑定 7afa8d11，均不能作为当前冻结修订的算子成本。当前 8b47dacd 的 `final-profile-2026-11-15.json` 是每档 100 次完整推理成本，缺少逐算子归因。矩阵结束后如继续优化算子，先采集绑定当前修订的节点数据；`profile-ai-nodes.mjs` 目前输出固定文件名，先完整保存旧证据或增加不覆盖已有文件的输出参数，再运行。默认 RIFE 激活为 rgba32float；后续试验不能把旧半精度描述当成当前实现。

画质基线（01:46）：再次检查冻结源码的实际运动对比图。原生成器在 t=5 s 硬切背景；149/150 两源帧的中间时刻为 t=4.983333 s，背景应仍属于前一镜头。对原生尺寸 PNG 的上方静态背景区域采样 512 点，RIFE 输出有 85.9375% 的样点更接近下一镜头 B，平均 RGB 与 A 差 22.9368 个 8-bit 步长。普通运动同一区域 A/B 差约 0.9720 步长。该局部检查为切换画质提供具体用例，不是完整 ground-truth 质量评分，也不证明镜头切换已修复。采样读取既有图像，不启动新 GPU 测试；见 [硬切背景观察](evidence/ai-usability-2026-11-14/resume-cut-observation-2026-11-14T17-45-49.164Z.json)。

本轮完整矩阵结束后依次推进：

02:09 切镜头保护准备：临时 `SceneCutTemporalStage` 注入布尔检测器与模拟模型，在真实 AiPipeline 上通过六个合同用例，覆盖普通运动继续推理、每对源帧缓存、硬切借用 A 不增加 RIFE/增强计数、硬切后真实 SR 单独计数、关闭、旧 epoch 请求。它没有 GPU 检测器、SDK 配置或真实画质修正，见 [六项合同证据](evidence/ai-usability-2026-11-14/resume-scene-cut-contract-2026-11-14T17-59-02.492Z.json)。

进一步检查发现六项用例中的 Seek 测试依赖随后发起新 epoch 的合成；如果 Seek 后暂不再请求帧，原 AiPipeline 没有把 reset 传给临时检测阶段，迟到检测仍会启动一次旧 epoch 的模型调用。新用例明确省去后续请求，原行为失败，内存候选增加可选 temporal `reset(epoch)` 传播后通过，旧模型调用从 1 次降到 0 次。生产类型、实现仍未改变，见 [reset 传播对比](evidence/ai-usability-2026-11-14/resume-scene-reset-2026-11-14T18-09-17.202Z.json)。后续实现必须同步增加这个接口和回归，不能仅靠最终结果丢弃来宣称检测阶段已取消。

保守色彩切换 CPU 参考采用源尺寸上的 32×18 点采样，不缩小实际模型输入；平均 RGB 差、广泛像素变化和二维色差直方图三个条件同时达到才保护。11 个必需图像用例和 4 个非法输入用例通过，既有硬切差 0.138655、变化比例 89.0625%、色差直方图距离 0.913194；普通运动、快速平移、曝光、渐变、字幕及小物体未触发。另保留两个非通过要求的边界观察：全画面闪光可能误判，灰度切换可能漏检。阈值仅为保守候选，不是普适切镜头准确率；尚未测 GPU 正确性、开销、真实视频误判或修正后图像。见 [CPU 参考证据](evidence/ai-usability-2026-11-14/resume-scene-reference-2026-11-14T18-08-22.037Z.json)。全部新文件在项目内临时区/证据区，首尾源码指纹继续为 8b47dacd。

02:18 补充：临时 GPU 检测器完成严格 TypeScript 检查，并在模拟设备上通过 6 项串行读回/epoch/关闭/异常用例。候选使用一组 compute workgroup、576 个源尺寸采样点和两个固定 16-byte buffer；这是源码实现与模拟合同，尚未运行 WGSL 或实测成本。见 [模拟 GPU 合同](evidence/ai-usability-2026-11-14/resume-scene-gpu-contracts-2026-11-14T18-12-28.043Z.json)。原矩阵结束后可执行 `.release-tmp/chrome-windows/resume-scene-gpu-gate.mjs`，其入口要求最后组合报告和矩阵 `server.log` 已存在，避免误开并行 GPU。

已准备 `.release-tmp/chrome-windows/resume-cadence-browser.mjs`，从现有实际视频 runner 派生，仅在新短测内采集唯一 rAF 时间及每个 SDK 成功呈现事件；尚未启动。它使用原生产构建，不改 SDK/媒体/音频输入，可在矩阵结束后建立隔离 SR 的实际时间戳基线，再测试调度修订。自然电影 CPU 取帧尝试未成功：现有 3.5 MB 测试用 ffmpeg 仅含 image2pipe/Matroska demux，不含 MP4；两个旧下载压缩包也不能视为可用的完整工具。未下载或替换工具，已有 MP4 原文件保持不变。后续可通过串行浏览器解码补充自然片段与误判观察。

保护诊断的拟定名称为 `detectedPairs/heldSynthesisRequests/sampledPairs/detectionP50Ms/detectionP95Ms`；其中 held 明确是阶段合成请求，包含校准调用，不是“已呈现帧”或真实 RIFE 生成。现有 AiPipeline 的 `enhancedFrames/interpolatedFrames` 仍按真实生成计数。临时包装器和公共合同候选尚未进入生产入口；最终实施必须同时更新 SDK 配置、可选 reset 合同、资源统计、API 文档与实际质量/性能测试。

1. 核对六个最终报告的原门槛、AI 有效开启时间、源码/模型哈希、操作、音频和资源曲线，补齐回归与未测性能边界。每个失败保持失败状态。
2. 针对已确认的隔离 SR 吞吐问题先建立能失败的回归或实机复现，再修改帧调度/预取；保留真实模型、输入尺寸、音频主时钟和 50 ms 迟到阈值。
3. 固定新源码指纹，完成受影响的单元、类型/构建、Chrome 操作和实际视频复测，再按任务清单要求验证六组长跑。不同指纹的通过记录不合并成一次交付。
4. 推进场景切换与遮挡画质：先保存运动、硬切及字幕边缘的真实输入/输出对比和评价指标，再选实现。当前 RIFE 硬切存在颜色过渡，镜头切换检测尚未实现；不能将混帧或重复帧记作真实中间帧生成。
5. 更新 API、相关包 README、CHANGELOG、Chrome 兼容说明与验收报告，发布实际测得的可用档位和边界。结束时关闭本任务的 Chrome、服务与测试进程。

## 必须继续沿用的限制

所有生成文件、缓存、模型、媒体、构建、临时文件和报告只写入 `F:\Kaifa\MX-Player-Max`；工具通过现有 `windows-chrome.ps1` 路径隔离入口执行。Chrome headless、静音、BelowNormal，GPU 测试串行；用户提出游戏或降载要求时立即调整。

Windows 当前安装 Chrome 与 RTX 5070 继续优先。Firefox、物理 macOS Safari、移动端与物理音画测量暂缓。1080p/120 FPS 和其他尚未通过的档位不能提前宣称支持。本目标尚未完成。
