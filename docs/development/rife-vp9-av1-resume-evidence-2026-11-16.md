# 恢复执行后的证据快照

**本次接续最新终态：原能力长期平均资格5/6，稳定性仍有缺口。** 新隔离360p完整组合已完成1800.793有效AI秒，58.000901FPS、PCM99.852351%、音频/GPU/renderer invalid/fallback错误0；1687丢帧、507个低速窗口和最长248.145秒连续低速完整保留，不能称全程60FPS。非隔离预定单次长测在326.040秒观察到真实underrun1，工装按原条件停止，队列failed、exec90799退出1，没有重试。旧非隔离音频失败与新失败均保留。[同身份六档审计](evidence/rife-vp9-av1-2026-11-15/both-independent-qualification-final-audit-2026-11-16.json)确认5个完整平均门槛通过、一项未完成/音频失败；[完整低速审计](evidence/rife-vp9-av1-2026-11-15/isolated-both-clock-limited-long-audit-1794762926297.json)独立记录稳定性。以下4/6与running段落为历史时点。

源码/build继续冻结为`2f5e347c/fbaa5189`。独立双输出f32卷积的上游完整oracle与三尺寸三phase输出/中间张量零差通过，但后续事前性能门槛仍单独判定，不采用为生产。新的媒体时钟timeout与rAF竞速候选已通过CPU取消/epoch/有界read/释放合同，三份独立build已生成；实际GPU/PCM调度对照已在唯一串行队列中开始。候选没有重定义全局native rAF，受控56.6Hz回调夹具和自然浏览器分别记录，未修改生产SDK或原验收门槛。[接续检查点](evidence/rife-vp9-av1-2026-11-15/checkpoint-clock-wakeup-2026-11-16.md)记录工具和待验收范围。整体目标active、未完成。

**本次用户再次明确恢复后的执行进展**：重新读取原需求与当前工作区，source/build仍为完整`2f5e347c08def6d1cc6fd04532b89280f5860a86ecfedbeab81c30a3753daf70` / `fbaa5189eb9739b5949d26b979d3f9fd28fdc3cb2ea0abe0bbdb312017e12e19`。启动前无Overwatch或任务Chrome/Node残留。旧诊断工装只是原播放脚本的未执行副本，其scratch相对import不可运行，已保留并建立独立v2工装；未修改SDK、模型、测试、包文档或demo产物。

单组非隔离360p完整组合400秒native API诊断已完成：[原报告](evidence/rife-vp9-av1-2026-11-15/audio-starvation-diagnostic-v2-first/both-motion-640x360-30-long-60-non-isolated.json)记录400.668秒、59.959867FPS、24027增强/11938真实中间帧、PCM99.997754%、音频0/0和异步GPU错误0。记录AudioDecoder/VideoDecoder真实提交和回调、真实PCM发送/Worklet消费、Demux Worker读回、既有GPU提交/fence、主线程10ms timer长间隔与Long Tasks。没有新增GPU fence或query，没有替代音频；记录最多24000事件，有测量开销，不作无插桩长期资格。[分析](evidence/rife-vp9-av1-2026-11-15/audio-starvation-diagnostic-v2-first-analysis.json)保留两段低于57FPS的约一秒窗口55.769230/49.571020FPS；尾部保留事件范围内audio回调最大间隔321ms、PCM发送最大31.9ms，未复现欠载。原欠载发生于236.912–246.336秒的9.424秒采样间隔，现有旧记录不能证明其OS、CPU、GPU或Worker原因。只读System日志首次FilterHashtable查询没有正确限定时间，结果弃用；精确UTC XPath查该时间段未返回相应警告/Display/Kernel-Power记录，也不能据此排除系统原因。

后续事先固定为：诊断成功且无欠载后，取消插桩执行双环境120秒短测；通过后先跑此前未执行的隔离组合1800秒，再对非隔离组合进行一次独立1800秒验证。每环境只执行这次预定尝试，失败停止队列，不自动重试；原failed报告与4/6长期快照保持。实际FPS57、PCM97%、50ms迟到、0.6预算、模型输入/精度、禁降级与不循环保持。通过新的单次运行不等于旧欠载已被实现修复。整体目标继续active、未完成。

新[独立队列](evidence/rife-vp9-av1-2026-11-15/both-independent-qualification-1794760417533/status.json)的双环境无插桩120秒组合均以0退出，约60.01FPS、音频/GPU错误0。当前隔离组合1800秒正在执行，非隔离长期仍pending；没有提前计为5/6或6/6。GPU严格串行、headless静音与游戏守卫继续生效。CPU独立准备了[双输出卷积实验条件](evidence/rife-vp9-av1-2026-11-15/dual-output-conv-preregistered-v1.json)，保留f32和每个输出原累加顺序，共用输入读取；11项CPU覆盖/原生receiver合同通过，尚未进行GPU编译、数值或性能验证，未修改生产SDK。该GPU实验必须等待整个长队列退出，不能同当前长测竞争。

2026-11-16，Asia/Hong_Kong。整体目标active、未完成；当前源码/build保持`2f5e347c/fbaa5189`。原长队列已failed并退出，独立探测队列为completed-with-retained-failures，用户Chrome保留。所有原始失败、资产、未提交修改和历史清单均保留，没有提交、重置或发布。

| 同修订原能力长期 | 有效AI秒 | 提交FPS | 观察期丢帧 / 低速窗口 | 资格 |
|---|---:|---:|---|---|
| 720p SR x2，非隔离 | 1800.250 | 30.000278 | 0 / 0 | 原能力通过 |
| 720p SR x2，隔离 | 1800.945 | 29.998140 | 4 / 1，SR阈值28.5 | 原能力通过，波动保留 |
| 720p RIFE，非隔离 | 1800.301 | 59.999967 | 0 / 0 | 原能力通过 |
| 720p RIFE，隔离 | 1800.986 | 59.881087 | 6 / 8，RIFE阈值57 | 原能力通过，波动保留 |
| 360p RIFE＋SR，非隔离 | 459.112部分观察 | 58.334350曲线值 | 音频underrun1 | 失败，未完成1800秒 |
| 360p RIFE＋SR，隔离 | 未执行 | — | — | 未验证 |

长期资格4/6，不能称原六组全部完成。[全曲线审计](evidence/rife-vp9-av1-2026-11-15/original-capability-long-audit-1794758674803.json)逐点检查实际倍率、epoch、AudioContext、AI阶段、尺寸、模型与原门槛。隔离RIFE的两段低速均约4.1秒，最低25.29/28.16FPS；最后60秒59.995837FPS。检测p95低于1ms时阶段wall推理p95升至66.995/56.645ms，[分析](evidence/rife-vp9-av1-2026-11-15/rife-isolated-slow-window-audit-1794758296928.json)保存所有窗口及宽时间带全卡遥测，未宣称CPU/GPU或其他应用因果。输出纹理分配增加一个720p RGBA8纹理后稳定，不把分配统计当销毁证明。

非隔离组合的[部分曲线审计](evidence/rife-vp9-av1-2026-11-15/both-audio-failure-audit-1794759283099.json)记录首次underrun在246.336秒、音频缓冲为0，后来恢复。459.112秒曲线PCM实时率97.360775%，11个低于57窗口，无零提交窗口；平均PCM通过也不能掩盖underrun1。确认硬失败后只停止经精确父Node核实的任务headless浏览器。[现场](evidence/rife-vp9-av1-2026-11-15/both-non-isolated-audio-failure-stop-1794758527635.json)与原failed报告均保留；停止后GPU observer缺失不是已证明的shader错误。下一步仍需定位缓冲耗尽原因，不能把此部分时长算作长期通过。

同修订检测对照的固定绝对条件通过；隔离相对比较因新增1丢帧/低速窗口，而GPU参考二者为0失败。新720p完整组合与持续1.25倍速的原四份短测仍失败，未改57FPS、97%PCM、50ms、0.6预算、模型尺寸或精度。

独立[模型队列实验](evidence/rife-vp9-av1-2026-11-15/post-resume-independent-probes-1794758702908/status.json)已完成两种倍率，均为每路径240真实完成输出/120批次，36项奇数/原尺寸多phase原像素误差0。1.25倍率RIFE/组合平均批次wall降低6.5065%/8.9756%，p95不变差，达到[事前实验条件](evidence/rife-vp9-av1-2026-11-15/queued-experiment-preregistered-1794757248155.json)。1倍率RIFE仅降低1.2244%，联合条件失败；组合单项降低9.3355%仍单独保留。均未采用为生产SDK实现。预上传48张720p输入排除了真实解码、上传、检测、AudioWorklet和renderer成本，批次wall/2不代表单帧延迟、GPU纯时间或SDK FPS。

2200秒公共SDK Seek的双环境短测已完成：新epoch为1，实际倍率全程1.25，40.528/40.448秒时钟、PCM、单调安全时间戳和全段50ms漂移合同通过；真实中间帧1636/1648。FPS45.746151/46.207476仍低于57，两个原validation=false保持，不用时间轴通过代替性能。原初版工装保留，独立v2合同的9项CPU正/负用例不计入933冻结单元。

[实际adapter能力探测](evidence/rife-vp9-av1-2026-11-15/post-resume-independent-probes-1794758702908/subgroup-matrix.json)确认Chrome157/RTX5070有timestamp-query、shader-f16和subgroups，但没有chromium-experimental-subgroup-matrix，configs为空，未请求该device feature。没有强制backend/flags，不从ANGLE或shader-f16推断矩阵支持。

VP9技术专项22/22、dav1d AV1 Main8-bit420专项24/24及933单元/132文件、35质量、28release合同、类型/build、renderer像素和完整数值门禁继续仅证明原冻结修订。VP9/AV1 WASM均restricted；threaded glue、独立机器构建/发布法律审查及AV1未验证10-bit/film grain/HDR不声明通过。其他浏览器、物理音画和总release readiness的latest-1、通用播放长期、Docker缺口仍独立存在。

源码、模型/WASM、媒体、工装、报告与本文身份见[新清单](evidence/rife-vp9-av1-2026-11-15/post-resume-delivery-inventory-2026-11-16-4of6.json)，历史清单未覆盖。[退出审计](evidence/rife-vp9-av1-2026-11-15/post-resume-cleanup-1794758922188.json)确认任务Chrome/Node与4189/4190/4398等测试端口无残留，用户Chrome31460保留；这只是此快照的退出状态。继续的诊断或实现必须建立新身份/证据，不能拼接成当前修订原六组全部通过。
