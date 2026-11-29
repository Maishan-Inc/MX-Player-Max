# RIFE 第二轮、VP9 SDK 接入与 AV1 WASM

v8 已将五个经过等精度验证的 RT4KSR 卷积接入默认路径。目标 B 双环境真实 60 秒均通过：非隔离 60.02 FPS，隔离 58.95 FPS（10 个低速短窗）；均零音频欠载。v7 正式队列已结束，保留原失败。A/C 及新源码长期仍待独立复核，公开 WASM 仍 restricted。 [v8 实现、对照和后续门槛](sr-deploy-spatial-pair-v8.md)。以下旧版本进度按其日期保留。

v7 真实 A 已有四份300秒数据，非隔离默认观察期0丢帧/0低速，隔离默认3丢帧/4低速、同环境参考0/0；[配对观察](evidence/rife-vp9-av1-2026-11-15/spatial-residual-a-paired-observations-v7.json)保留全部原门槛。当前47项队列继续验证其他交付；不以两环境约60FPS的平均值启动本修订长期。

2026-11-29 v7：RIFE 的 40 个 f32 残差卷积已正式采用空间成对计算，保留原单像素参考。1022 单元/143 文件及工程审计通过。正式全模型零差，实测 GPU pass sum 均值较两侧参考缩短 11.91%/14.38%。[采用证据](evidence/rife-vp9-av1-2026-11-15/spatial-residual-engineering-and-selection-v7.md)及[47 项同源码队列](evidence/rife-vp9-av1-2026-11-15/spatial-residual-formal-v7-1795914889952/status.json)是当前入口；v6 的 A 失败不改判，旧长期不继承。

2026-11-29 当前：四例 A 已结束，隔离组通过，非隔离默认尾段 59.084170 FPS 未达到 59.5，观察期19丢帧和8个低速窗口也未达到相对改善要求。原45/46与本次失败分别保留，不再请求授权或重复同一配对；当前修订不启动1800秒。新固定通道实验数值零差、性能不合格，未改生产。见[实测与Codec范围更正](evidence/rife-vp9-av1-2026-11-15/v6-a-and-codec-evidence-2026-11-29.md)。

2026-11-29 当前：v6全部正式与诊断队列已退出，源码/构建/673源码与139资产工具身份一致，用户Chrome保留。正式45/46及A失败保持，1800秒未获资格；有效GPU引擎诊断130秒约60FPS/零观察期丢帧仅为诊断，未改判。一次原条件四例300秒A专项的执行器/分析/计划已准备，因原计划“不追加确认”正等待用户明确允许，尚未启动GPU；[当前完整检查点](evidence/rife-vp9-av1-2026-11-15/audio-refill-awaiting-a-approval-2026-11-29-v6.md)。整体active、WASM restricted，下面执行中段落是历史时点。

2026-11-29 最新正式终态：v6 source `f0b2525f…` / demo `7e898c23…` 的46任务已45通过/1失败、actual exit1、源码/构建与退出检查一致。非隔离GPU检测参考一次真实音频欠载失败，默认隔离A额外drops/低速/尾及两环境相对条件未满足，严格14前置有2项false，1800秒eligibility全部false；未启动长期。[完整失败与诊断记录](evidence/rife-vp9-av1-2026-11-15/audio-refill-failure-review-2026-11-29-v6.md)保留45项技术/短性能通过、完整数值/图/Codec及原门槛。CPU诊断不支持几秒低速由主线程GC导致；一次修复真实GPU PID覆盖的诊断执行中，不改判A、不自动重试完整失败。整体active，公开WASM仍restricted；下面running段落为历史时点。

2026-11-29 接续：同v6 source `f0b2525f…` / demo `7e898c23…` 的新队列已实际完成28/46任务且全部通过，包含原六档/控制、完整数值/全尺寸、B双环境60秒、C连续1.25×双环境300秒、电影/odd24、AI23/VP922/AV124。新的[资源归因](evidence/rife-vp9-av1-2026-11-15/audio-refill-resource-profile-review-2026-11-29-v6.md)通过原480/240样本及CPU/GPU边界，所有旧失败不改判。唯一session73436/driver39040继续结构画质/校准/资源/自然图及A双环境四份300秒和完整profile；当前源码尚无1800秒资格，全部前置后才进入已登记十例长期。

2026-11-28 最新：v6 Audio/Core补帧修复的 source `f0b2525f…` / demo `7e898c23…` 完成严格类型/构建、1021单元/143文件、57质量/28发布脚本检查与包/WASM审计，原发布readiness缺口保留。用户已明确结束游戏；唯一 session73436 / driver39040 正在[46任务串行新资格](evidence/rife-vp9-av1-2026-11-15/rife-audio-refill-formal-v6-1795880841789/status.json)，新增音频观察on/off两任务实际通过、四个60秒个案约60FPS/零欠载。其余原44完整门禁与新源码十例1800秒仍待执行，不继承旧资格。[当前身份/范围/阶段状态](evidence/rife-vp9-av1-2026-11-15/audio-refill-checkpoint-2026-11-28-v6.md)保留原门槛与真实进度。

旧v5[严格部分审计及三张实际看图复核](evidence/rife-vp9-av1-2026-11-15/rife-submission-long-partial-review-2026-11-28-v5.md)已完成：四例完整、非隔离组合和两环境RIFE资格成立，RIFE同时满足原A长期全部条件；隔离组合因14次欠载失败，SR750.410秒只末快照、后五例未执行。原队列已退出、源码/构建一致、用户浏览器保留；不能恢复或拼接v6。整体active，VP9/AV1公开WASM仍restricted。下方各“当前”段落是历史时点。

2026-11-28 23:20 接续：v5 `eead7baa…`/demo `005b4e94…` 的 44/44 正式短任务和全部 13 项长期前置通过，实际提交资源/画质/Codec 证据保留。v5 十例长期队列已 failed/exit 1：前四例各 1800 秒，其中隔离 360p 组合有 14 次真实音频欠载；非隔离组合及两环境 RIFE 运行门禁通过，但 A 额外长期分析尚待完成。第 5 例 SR 约 750 秒因 Overwatch 出现中断，其余五例未执行。旧 session 60363/driver 50052 已退出，不能恢复或拼接新源码资格。

v6 已按 [实施前登记](evidence/rife-vp9-av1-2026-11-15/audio-shared-refill-plan-2026-11-28-v6.md) 补失败先行合同并修复共享 PCM 正常消费反馈及同一阻塞视频包的有界音频前读。新增倍速/零消费保护后的 [专项检查](evidence/rife-vp9-av1-2026-11-15/audio-shared-refill-focused-check-2026-11-28-v6.md) 为 Audio 27/Core 35 项通过；全仓工程、新源码身份、GPU/同源码长期仍待验证。最新用户指示是正在游戏、保持 GPU 测试停止，继续 CPU 分析/文档；所有原门槛与旧失败保留。VP9/dav1d AV1 技术接入已存在，公开 WASM 继续 restricted，线程/法律/独立机器/其他实机状态各自保留。下方“当前/执行中”段落属于其日期的历史记录。

11-22 11:42 当前接续：MP4 正文按 DTS 选包、物理布局合并有界 Range 的修复已采用，source `985f8f3cd3066e4586d859f41ad9539a5f4cac28a324df6eb249c4089bcbb6eb` / demo `8d74ee1e8fe5057cfea5a4ee7aa3e7d863d307edae6095974f2caae391504b7f`。严格类型/构建与 1011 单元/142 文件、六例电影控制通过。唯一 exec84330 / driver66936（UTC 创建毫秒1795316848730）的 [36任务正式短组](evidence/rife-vp9-av1-2026-11-15/mp4-range-formal-v1-1795316848773/status.json) 已结束前23任务，其中22通过；缓存归因首120样本两侧 GPU mean 改善4.410813%/6.725217%，首失败不改判。B60、C持续300双环境、原六档/电影/odd24、Chrome AI23/VP922/AV124、完整数值/画质/资源门禁通过，A与profile/SDK观察仍在串行执行。新修订尚无1800秒资格；[当前进度](evidence/rife-vp9-av1-2026-11-15/mp4-range-progress-2026-11-22-v1.md)、[接续核对](evidence/rife-vp9-av1-2026-11-15/mp4-range-resume-2026-11-22-v2.md)及 [事前允许的一次确认范围](evidence/rife-vp9-av1-2026-11-15/mp4-range-batch-candidate-2026-11-22-v1/formal-short-plan.md) 保留原条件与失败。整体 active、VP9/AV1公开WASM restricted；下方段落是此前修订的历史时点。

11-22 当前执行：正式首队列前五个完整数值/queued36像素任务通过，第六个缓存数值、120样本、p95及资源通过，但两侧GPU均值改善4.947074%/5.434205%，一侧未达到事前5%，原队列保持failed/exit1并已完整退出，source456023/demo44b570未变。[一次扩展复核与继续计划](evidence/rife-vp9-av1-2026-11-15/queued-slot-formal-2026-11-22-v1/continuation-plan-v1.md)在新GPU开始前登记：只执行原未运行的30任务，最后只做一次每组480样本的归因确认，5%/p95/数值门槛不变，不重判首失败、不自动重试。唯一exec17197的[新继续队列](evidence/rife-vp9-av1-2026-11-15/queued-slot-formal-continuation-v1-1795289419996/status.json)正在B60双环境，C300及其余门禁随后；新长期尚未获得资格，整体active、公开WASM restricted。

11-22 当前正式修订：调度时隙修复已采用到TS，source `4560238191e530f360e000c66adf1b51384f0a02df985cea9132c4631d127bee` / demo `44b57032d96189e763e6cd4017d1385b6bf183198b3cc107ba046fe27ee7d1f0`。新增1×/1.25×公共调度合同先保存原2项失败，修复后通过；严格类型/构建、1004单元/141文件、质量/发布单测、计数漂移、包与VP8/VP9/AV1资产审计通过，完整release readiness仍有外部验收缺口。完整运行时JS与已验证候选逐字节相同，仅debug map不同；这不继承候选或旧6d0e的GPU/长期资格。用户结束游戏后核实无游戏/任务GPU进程，用户Chrome根34444保留。现在建立新的正式共同身份与36任务串行资格：B事前固定60秒、C连续300秒、A两后端双环境各300秒及原固定条件，全部适用门禁通过后才启动十例各1800秒。当前[工程报告](evidence/rife-vp9-av1-2026-11-15/queued-slot-engineering-1795288372065/report.json)、[正式事前范围](evidence/rife-vp9-av1-2026-11-15/queued-slot-formal-2026-11-22-v1/plan.md)和[接续记录](evidence/rife-vp9-av1-2026-11-15/queued-slot-progress-2026-11-22-v1.md)为入口。整体active，VP9/AV1技术实现保持、公开WASM restricted；以下是历史时点。

11-22最新接续：用户已结束游戏，source6d0e/正式demo3f4d仍保持，原长期9/10与绑定复用SDK2/4不改判。独立调度候选PPb814/demo44b570的B60秒、C持续300秒双环境4/4通过，组合约60.007FPS，持续1.25×59.917/59.902FPS、最长连续低速2.050/1.022秒、观察期丢帧与音频错误均0；无新长期资格、尚未采用TS。完整数值/奇数边界/校准五任务已通过，原六档/电影/奇数24FPS/Chrome AI23和画质门禁正在严格串行验证。当前[接续记录、完整窗口及身份](evidence/rife-vp9-av1-2026-11-15/queued-slot-progress-2026-11-22-v1.md)保留GPU启动前的工装配置失败及GC诊断限制，整体active、WASM restricted。下方是既有修订的历史时点。

11-22 本修订长测与交付审计已结束：source 6d0e372b… / demo 3f4d8a8e…，十例各1800秒有效AI，9/10通过。原六档和A全部固定长期条件通过；B隔离通过，非隔离因一次真实音频欠载失败；C双环境通过原57FPS平均门槛，但107/186个低速窗口与最长13.306/68.277秒连续低速均保留。完整[本修订报告](evidence/rife-vp9-av1-2026-11-15/source-feature-final-2026-11-22-1795279954773/delivery-final.md)、[窗口图及复核](evidence/rife-vp9-av1-2026-11-15/source-feature-final-review-2026-11-22-v1.md)和独立退出记录已生成，原exec88321以1退出 completed-with-failures，用户Chrome保留。1002单元/140文件、50质量检查、20个JS包结构与Chrome AI23/VP922/AV124已通过。整体active，继续独立绑定复用候选的GPU/SDK验证；未采用候选、未批准restricted WASM，旧失败不改判。下方日期化段落为各自历史快照。

11-22接续：重新读取附件与指定规范，唯一exec88321继续运行，source`6d0e372b…`/demo`3f4d8a8e…`的123项身份全部一致。九例已结束、八例原判定通过；新隔离B1800.813秒/59.981458FPS、非隔离持续C1800.522秒/59.226345FPS、两者音频0/0。C的107个低速窗口和最长13.306秒连续低速保持；非隔离B真实音频欠载失败不改判。最后隔离C执行中，A长期附加条件、十例最终审计/图/身份清单与退出待完成。仅准备独立绑定复用候选，实际GPU须等现有队列退出后验证。见[本次接续证据](evidence/rife-vp9-av1-2026-11-15/source-feature-long-resume-2026-11-22-v1.md)。整体active，WASM仍restricted。

11-21 23:33接续：唯一exec88321仍运行，重新计算source`6d0e372b…`/demo`3f4d8a8e…`及123项冻结身份全部一致；原六例各1800秒原判定通过。新B非隔离平均59.874456FPS、PCM99.806213%，但真实音频欠载1次，原validation/队列失败保留。隔离B执行中，C双环境待执行，A额外长期稳定性与最终交付/退出待完成，整体active。新[接续和失败证据](evidence/rife-vp9-av1-2026-11-15/source-feature-long-resume-2026-11-21-v3.md)记录4.5249秒采样停顿；同步Heap下降不是GC根因证明。仅在独立证据目录准备有界GPU绑定对象复用调查，不修改冻结播放源码、包文档、测试、demo或旧报告。

11-21 新的唯一十组长期已经启动，exec88321，source`6d0e372b…`/demo`3f4d8a8e…`保持。一次登记A复核四份300秒全部通过，两个默认环境原固定绝对/相对条件均满足，原相对失败及151秒PCM/呈现停顿未改判；[完整新前置](evidence/rife-vp9-av1-2026-11-15/source-feature-qualified-short-2026-11-21-v1.json)允许原六组、B和C各双环境1800秒。当前第1组非隔离360p组合执行中，所有阶段/输出/PCM与资源曲线记录；[长期固定条件和身份](evidence/rife-vp9-av1-2026-11-15/source-feature-long-checkpoint-2026-11-21-v1.md)及[状态](evidence/rife-vp9-av1-2026-11-15/source-feature-long-v1-1795261763911/status.json)是当前入口。VP9/AV1同源码专项与实际资产范围见[新技术复核](evidence/rife-vp9-av1-2026-11-15/source-feature-codecs-review-2026-11-21-v1.md)。全十例、A附加稳定性和最终退出/冻结审计完成前整体active；公开WASM仍restricted，其他实机/法律/线程/独立重建范围分别pending。

11-21 完整正式短测已经结束：同一source`6d0e372b…`/demo`3f4d8a8e…`的36/36任务、30份媒体、8份完整profile、缓存全逻辑36项零差/三组120样本及Chrome AI23/VP922/AV124均通过，测试进程/端口退出。最终[原始汇总](evidence/rife-vp9-av1-2026-11-15/source-feature-validation-analysis-2026-11-21-v1.json)仍判A隔离相对低速窗口失败：参考0/295、默认1/295，151秒附近真实PCM与呈现同时停顿。绝对A全部通过但长期资格保持false。按[事前登记](evidence/rife-vp9-av1-2026-11-15/source-feature-stability-confirm-preregistration-2026-11-21-v1.md)只做一次新四份300秒配对复核，无剔除/放宽/自动重试；旧失败不改判。完整profile与开销见[新说明](evidence/rife-vp9-av1-2026-11-15/source-feature-formal-profile-complete-2026-11-21-v1.md)。尚未绑定的长期工装已修正SR精确素材帧率，保持95%及至少28.5门槛；新的1800秒仍未启动，整体active、WASM restricted。

11-21 当前正式身份为 source`6d0e372bbbd210f11319167e1038b07a972974a63c8a5cd2a99d039083e71d6e`、demo`3f4d8a8eb223239a7d2379e2bd2077131a8f7e56aac5775e8ab9cb72f721c1a2`。[工程报告](evidence/rife-vp9-av1-2026-11-15/source-feature-engineering-1795255163772/report.json)确认严格类型/构建、1002单元/140文件、50质量检查及包/WASM审计通过；完整发布readiness仍缺独立实机/长期/Docker证据。用户已结束游戏，新的唯一[source-feature正式队列](evidence/rife-vp9-av1-2026-11-15/source-feature-validation-v1-1795256171017/status.json)已开始：当前执行器缓存开/关36项数值与三组120样本归因、完整数值/画质/Chrome矩阵、B40秒、C持续300秒双环境、A固定300秒绝对与相对比较及8组完整profile。14个compiled包、33份工装、64份资产已绑定并冻结。正式1800秒尚未启动，旧修订/候选长期资格不继承，原失败和WASM restricted保持。见[新验收条件](evidence/rife-vp9-av1-2026-11-15/source-feature-validation-checkpoint-2026-11-21-v1.md)。

11-21 最新：源帧 encoder 复用候选已正式采用，保留完整 f32/尺寸/五 IFBlock、0.6预算、50ms迟到、真实PCM和两输出边界。独立候选通过36项完整图零差、11项生命周期、两侧120样本 GPU mean 改善7.57%/6.26%，SDK B40/C60双环境约60/59.84–60FPS；隔离C一个56.96FPS窗口与所有启动丢帧保留。[原始归因](evidence/rife-vp9-av1-2026-11-15/queued-source-feature-profile-review-2026-11-21-v1.md)、[SDK分析](evidence/rife-vp9-av1-2026-11-15/queued-source-feature-sdk-analysis-2026-11-21-v1.json)只属于候选，不构成新正式长期资格。正式新增25项夹具的原10失败和 encoder创建失败均先保存，修复后26/26专项通过。

同时修复页面计数/时间边界与独立WebGPU页面的types import map；v3原失败、旧主机失败及无合格卷积探索均不改判。当前正在完成新源码的严格类型/工程检查、自动计数和新共同 source/demo 冻结；随后重跑全部适用GPU/Chrome、A固定300秒和B/C。每组1800秒仅在前置全部合格后启动，旧27f58/cca及候选报告不继承。整体active，VP9/AV1技术实现保持，公开WASM仍restricted。以下“正在”段落均是各自历史时点。

11-21尺寸预检修复后的新身份：source`cca59187…`、demo仍`920a215d…`，985单元/139文件、42质量、严格类型/构建、包边界与VP8/VP9/AV1资产审计通过。aa1689队列B/C、原六档及odd24短测通过，但电影预检把MP4流ID`0x1`误作宽高；为修复工装已按PID/UTC毫秒核实停止队列及测试子树，用户Chrome14028保留。原电影失败、未完成Chrome矩阵和退出现场不改判。两个新增用例原实现均失败，修复后6/6专项及实际FFmpeg 854×480/52.21秒核对通过。重新验证30项共同修订门禁，不继承aa1689或旧长期，A绝对与相对改善均须通过；正式1800秒尚未开始，整体active、WASM restricted。见[当前检查点](evidence/rife-vp9-av1-2026-11-15/queued-production-checkpoint-2026-11-21-v2.md)。

11-21正式新身份冻结：source`aa168966…`、demo`920a215d…`，985单元/139文件、40质量检查、严格类型/构建、包与VP8/VP9/AV1审计通过。唯一正式GPU队列启动中，重新验证全部适用门禁，不继承旧长期。完成合同、实际绘制观察、旧失败和固定条件见[正式检查点](evidence/rife-vp9-av1-2026-11-15/queued-production-checkpoint-2026-11-21-v1.md)。正式1800秒尚未启动，整体active，WASM restricted保持。

11-21正式接续：合并候选ccce完整oracle/36项像素零差和B/C双环境短测通过；隔离C低速窗口及丢帧保留。适用电影六段模型和播放通过，但driver因canvas1280×720与Sintel组合输出1708×960不一致而failed，后续门禁未启动。新增GPU拒绝、默认等待漏释放与旧句柄提前释放的3项独立复现、12项生产失败均保存后，正式采用严格TS公共completion/queued合同、两输出Core消费与精确f32调度。随后补充复现并修复暂停时晚到句柄的等待竞态，以及failed管线仍计第二输出增强的问题，原失败日志保留。正在完成工程检查与新共同source/demo冻结；正式GPU、1800秒尚未开始，不继承27f58或ccce资格。VP9/AV1技术成果保留，最终同修订专项和公开WASM restricted分别记录。以下记录是各自历史时点。

11-21最新接续：用户已结束游戏，串行GPU验证继续。d177有界SDK调查已经结束、退出并清理：B双环境短测通过，C持续1.25x仍53.351300/53.595794FPS失败。精确f32转置卷积parity候选完整oracle/36项像素零差/关键张量零差通过，120样本完整推理wall下降6.737554%、p95不变差；plain及v1编译失败均保留。已构建独立有界+parity SDK合并候选，正在建立新冻结身份及独立数值/B/C短测，没有采用生产或启动长期。生产27f58/b6a523和原A/D长期资格保持；见[当前检查点](evidence/rife-vp9-av1-2026-11-15/queued-parity-sdk-checkpoint-2026-11-21-v1.md)。整体active、B/C未完成、WASM仍restricted。以下“正在”是历史时点。

11-21接续候选：用户已结束游戏，串行GPU任务恢复。当前生产source`27f58be7…`/demo`b6a523b4…`未改；项目内有界两输出候选demo`d177dba4…`单独冻结，不继承生产长测资格。[事前条件](evidence/rife-vp9-av1-2026-11-15/queued-sdk-candidate-plan-2026-11-21-v1.md)、4项原协议不支持异步提交的失败夹具、候选19项调度/完成边界与3项完成计数测试已保存；两个完整模型oracle、36项三尺寸/三phase双输出原像素零差通过。唯一候选队列exec60794正在[B/C短测调查](evidence/rife-vp9-av1-2026-11-15/queued-sdk-validation-1795226403636/preregistered.json)，尚未采用、尚无新性能/长期资格。绘制完成fence另记实际计数，原预算/50ms/精度/输入及真实PCM保持；所有旧失败、B/C未完成和WASM restricted状态不变。

11-21 08:46长期验收结束：source`27f58be7…`/demo`b6a523b4…`冻结一致，原六档双环境各1800秒经最终审计6/6通过，exec18801已退出0、测试Chrome/Node/端口已清理，用户Chrome根PID14028保留。A的同修订300秒绝对/相对改善与D原档位长期资格通过；B组合43.205454/41.243733FPS、C持续1.25倍速47.133003/46.914109FPS仍失败，整体目标active、未全部达成。VP9/AV1当前Chrome技术专项通过，公开WASM仍restricted。见[当前交付报告](evidence/rife-vp9-av1-2026-11-15/boundary-prefetch-final-delivery-2026-11-21.md)及[六组最终审计](evidence/rife-vp9-av1-2026-11-15/boundary-prefetch-long-final-audit-2026-11-21-v3.json)。以下时点记录及失败保留，不替代当前修订资格。

11-21 04:51接续：重新复算source`27f58be7…`/demo`b6a523b4…`与交接一致。聚焦电影六组及原六档40秒均通过，全部音频、renderer和GPU错误为0；聚焦队列已退出。唯一exec89205正在[完整前置验收](evidence/rife-vp9-av1-2026-11-15/checkpoint-boundary-prefetch-full-2026-11-21.md)，只继承同修订聚焦报告，重新执行当前Chrome158的生命周期、数值/画质、300秒稳定性和性能边界。代码/build保持冻结，正式1800秒尚未开始，整体active；旧失败和restricted状态不变。

11-21当前：source`27f58be7…`/demo`b6a523b4…`已采用三处PCM边界和空预取时隙修复，保留四项旧实现失败及候选生命周期证据。根类型/构建、968单元/137文件通过。d404独立队列已failed并退出：原六档5/6、隔离RIFE300秒56.50FPS及B/C性能失败；VP9/AV1与数值/画质通过仅属于d404。新修订唯一exec4796正在聚焦电影/原六档40秒复测，尚无新长期资格。见[当前检查点](evidence/rife-vp9-av1-2026-11-15/checkpoint-boundary-prefetch-2026-11-21.md)。整体active，原失败和restricted状态保持；下面的执行中指历史时点。

11-21共享PCM修复：source`d404891f…`、demo`9b4a0349…`，964单元/136文件和类型/构建通过。保留5项旧实现失败后修复SAB消费覆盖并发增量和reset交错。唯一GPU队列exec8628正在进行Chrome158独立资格，不继承旧长测。原VP9欠载仍failed，实际效果待复测。见[当前检查点](evidence/rife-vp9-av1-2026-11-15/checkpoint-shared-pcm-2026-11-21.md)。整体active，性能与restricted限制保持。

11-21最新：[Chrome158恢复检查点](evidence/rife-vp9-av1-2026-11-15/checkpoint-chrome158-recovery-2026-11-21.md)记录源/build未变、旧三组1800秒通过、隔离RIFE1473秒中断与SR未启动。当前Chrome158的独立短测exec53624已开始，不继承Chrome157的播放资格。整体目标active，旧失败与restricted发布状态保持。

11-16 03:06最新进展：当前生产source`78b70340…`/demo`bf0e5fab…`已采用真实512输入样本消费进度握手和最多60ms的已held兼容PCM交接，类型/构建、957单元/135文件及自动计数漂移通过。唯一GPU队列exec68205从此前失败的电影门禁开始，不继承旧修订资格；各适用短测与1800秒仍待完成。[当前检查点](evidence/rife-vp9-av1-2026-11-15/checkpoint-clock-wakeup-2026-11-16.md)记录完整身份和进程。旧8bba修订固定300秒稳定性及VP9 22/22、AV124/24、AI Chrome22/22通过，但必需电影音频underrun失败阻止长测；新720p完整组合和持续1.25x性能失败均保留。旧2f5e修订长期平均资格5/6及非隔离失败原样保留，不能算入当前新修订。发布restricted不变。

2026-11-15，Asia/Hong_Kong。当前目标 active：用户明确“现在不在游戏了继续任务”，解除GPU停止指示。原AI → VP9 → AV1完整目标保持，技术完成、性能达标、可发布分别判定；未标为完成。

**11-16 恢复证据已整理**：[同修订快照](rife-vp9-av1-resume-evidence-2026-11-16.md)记录原长期4/6、非隔离组合underrun失败及独立探测终态。两倍率队列实验的36项原像素比较均0误差；1.25倍率平均批次wall改善6.5065%/8.9756%达到事前实验条件，1倍率RIFE1.2244%未达到联合条件；均未采用生产SDK。2200秒Seek双环境40秒整段倍率/epoch/时钟/PCM/50ms漂移通过，FPS45.746151/46.207476低于57，原validation=false保留。实际adapter不支持subgroup-matrix。所有任务Chrome/Node/测试端口退出，用户Chrome保留。下一步需要音频补充事件诊断和实际SDK优化，不把纯模型或时间轴通过当性能/长期通过。以下running描述为历史时点。

**11-16 00:02 原能力队列终态failed，资格4/6**：非隔离360p组合在388秒观察中出现1次audio underrun；最近151秒PCM实时率约95.09%，不能满足原零音频错误条件。459.112秒的[停止前现场](evidence/rife-vp9-av1-2026-11-15/both-non-isolated-audio-failure-stop-1794758527635.json)再次确认underrun1，核实headless根11128的Node父63020正在运行精确的组合case后停止该测试浏览器，保留Node生成原部分曲线/failed报告；用户Chrome31460保留，无Overwatch。exec session43967已以1退出，原status为failed，隔离组合未执行，不重启该队列或修改其判定。源码/build首尾保持冻结身份。接下来核查音频缓冲与时钟，并在无任务GPU进程后继续独立队列/时间戳/能力探测；整体目标active，原六档长期尚不完整。

**23:55 原能力长期资格4/6**：[完整曲线审计](evidence/rife-vp9-av1-2026-11-15/original-capability-long-audit-1794758118484.json)确认隔离RIFE有效/wall1800.986秒、59.881087FPS、真实中间帧53587、PCM99.999741%、输出1280×720。累计与观察期丢帧均6，1764个短窗口中8个低于57FPS，最低25.291829FPS；没有零提交窗口。连续低速位于1088.761–1092.857与1721.868–1725.986秒，不能用平均掩盖；最后60秒59.995837FPS、完整1770–1800秒块60.002769FPS、尾滚动检测p95最大0.725ms。音频/无效帧/渲染回退/GPU验证错误0，实际倍速、epoch、阶段、模型和尺寸全曲线复核通过。GPU分配从569,203,364增至572,889,764bytes后保持，未称全程恒定或已证明销毁。两次丢帧后只读上下文均未发现Overwatch，只有一个任务headless；单点全卡/Windows引擎观测不能定位原因。非隔离360p组合1800秒已开始，隔离组合pending，exec session43967继续，源码/build冻结。原相对检测比较和新组合/持续倍率失败均保留。

**23:24 原能力长期资格3/6**：[新曲线审计](evidence/rife-vp9-av1-2026-11-15/original-capability-long-audit-1794756292285.json)确认非隔离RIFE有效AI1800.301秒、59.999967FPS、真实中间帧53649、PCM99.998778%。renderer丢帧/invalid/fallback、音频underrun/overflow、GPU错误均0；最低完整采样窗口58.106842FPS，低于57及零提交窗口均0，尾60秒60.000538FPS，完整1770–1800秒块60.007922FPS，尾滚动检测p95最大0.60ms。GPU分配始终569,203,364bytes。源码/build与冻结身份一致，未用新报告改写原failed矩阵或检测比较。隔离RIFE1800秒已开始，360p组合双环境pending，exec session43967仍活跃，源码/测试/包README/build继续冻结。

剩余新性能目标继续保留失败。只在`.release-tmp`准备[待执行探测](evidence/rife-vp9-av1-2026-11-15/pending-independent-probes-1794755514435.json)：有界双输出模型队列的完整像素/稳态归因、超过signed32微秒范围的SDK短测，以及实际subgroup-matrix能力读取。全部语法检查通过，GPU尚未执行；不得在当前长队列运行时启动。队列实验要求原模型/原尺寸/算术不变，并在真实GPU fence完成后计样本，不能把提前返回的纹理句柄或纯模型成本当SDK FPS。高时间戳探测保持原性能门槛，时间轴与性能分别判定。

上述准备现增加独立v2时间轴合同：完整观察时长、实际1.25倍率、稳定seek epoch、真实AudioContext/PCM和全段50ms提交漂移均检查；9项CPU正/负用例通过，未计入933冻结单元，也不代表GPU/SDK通过。旧初版工装及hash快照保留。[队列实验事前条件](evidence/rife-vp9-av1-2026-11-15/queued-experiment-preregistered-1794757248155.json)固定两路径平均批次wall改善至少5%、p95不变差、36项原像素误差0和真实完成计数；只决定是否值得进一步SDK实现调查，不替代57FPS/97%PCM/1800秒或原模型门禁。GPU尚未执行，待唯一长队列退出后串行运行。

**22:54 原能力长期资格2/6**：隔离SR新报告有效AI1800.945秒、29.998140FPS、真实增强54030、PCM100.000241%，源码/build首尾保持同`2f5e347c/fbaa5189`。累计renderer丢帧6，initial已有2，观察期新增4；1767个短窗口中1个低于28.5FPS（1340.145–1341.167秒为26.418787FPS），零提交窗口0，尾60秒29.994389FPS。全部audio underrun/overflow、renderer invalid/fallback及异步GPU错误0。原停顿、游戏重叠报告和failed矩阵保留，不改判。新[完整曲线审计](evidence/rife-vp9-av1-2026-11-15/original-capability-long-audit-1794754481727.json)合并此前干净非隔离SR作为同身份个案资格；不把原failed矩阵重写为通过。非隔离RIFE已进入1800秒长测，其余三组pending，exec session43967仍活跃。

**22:24 原能力独立长测接续**：[新driver](evidence/rife-vp9-av1-2026-11-15/common-final-original-capability-1794752635209/status.json)只补目标D剩余五组，各1800秒，exec session43967仍活跃。独立启动依据是同修订原六档短测6/6及RIFE固定绝对条件双环境通过；它不重跑或放宽目标A的相对改善比较。隔离SR当前running，其余四组pending，同冻结`2f5e347c/fbaa5189`；两模型与长期媒体重新核验，headless/GPU严格串行、静音真实PCM、游戏8秒守卫、用户Chrome保留，原failed矩阵/比较、新组合及持续倍率性能失败均保持。

[工作组实验](evidence/rife-vp9-av1-2026-11-15/workgroup-shape-experiment-analysis-1794752690239.json)已完成：8×8/16×4/4×16各120样本/路径，候选没有一致收益，均不采用。16×4原上游完整模型与65×67/641×359/1280×720三个phase完整像素门禁通过，参考差值均0；4×16数值和两候选实际SDK/长期资格未验证。不将profile倒算为实际FPS，也不以实验语法、CPU合同或数值通过宣称性能目标达成。

**22:18 同修订检测对照终态为failed**：[原比较](evidence/rife-vp9-av1-2026-11-15/common-final-resume-1794750813064/detection-comparison.json)非隔离通过；隔离planar平均59.986045FPS、新增丢帧1、低于57窗口1/294，GPU参考二者均0，因而固定相对改善条件失败。两环境绝对短测条件通过，尾60秒FPS均≥60.000505，尾滚动检测p95从GPU5.30/5.34ms降为planar0.60/0.725ms；这不能将相对失败改为通过。driver以1退出，剩余五组1800秒均未开始；任务Chrome/Node与测试监听端口已退出，用户Chrome31460保留。当前转入独立f32工作组候选归因，仍不修改冻结源码/build：8×8参考已完成，16×4正在测量。CPU覆盖/拒绝合同12项通过，完整数值工装已准备但尚未运行；所有实验均不代表SDK性能或长期达标。旧failed矩阵和本次failed比较保持。

**21:53 恢复同修订验证**：只读检查确认Overwatch与旧任务Chrome/Node均退出、相关测试端口空闲，用户Chrome31460保留。源码`2f5e347c`、demo build`fbaa5189`、两模型及两份长期媒体哈希均与冻结证据一致。新[恢复driver](evidence/rife-vp9-av1-2026-11-15/common-final-resume-1794750813064/status.json)已经启动原六档40秒预检，之后串行执行最终修订GPU/planar检测各双环境300秒对照，门槛通过才补剩余五组各1800秒长测。进程句柄exec session94638仍活跃；当前仅running，不计为通过。原失败矩阵与先前blocked记录保留，不覆盖。每组重新核对冻结身份、无并行headless/游戏；若游戏再次出现，只停止已核实Node父进程的任务浏览器并保存中断报告。参与指纹源码/测试/包README与demo产物继续冻结。

**恢复预检已完成**：新原六档40秒双环境全部通过，源码/build首尾一致，原模型/尺寸/预算和PCM保持。SR非隔离/隔离29.988380/29.990119FPS，RIFE60.042429/60.031089FPS，360p组合60.006912/60.011825FPS；全部音频underrun/overflow、GPU验证、renderer invalid/fallback为0。隔离SR累计1帧丢帧保留，不声称所有丢帧为0。目前GPU检测双环境300秒参考正在运行，随后同修订planar对照；正式剩余五组长期尚未启动。新短测不替代1800秒资格。活句柄及后续条件见[恢复检查点](evidence/rife-vp9-av1-2026-11-15/checkpoint-resume-1794750813064.md)。

**21:08 阻塞复核**：连续三轮确认同一GPU停止约束后，目标工具返回`blocked`。当前Overwatch21356仍在运行，任务Chrome/Node无残留，原长driver终态failed而非等待中的活进程。首轮完成中断/停顿审计与部分清单，第二轮完成[原要求核查](rife-vp9-av1-requirements-audit-2026-11-15.md)并修正公共AI API旧黑画面长期表述；本轮确认已没有可独立完成的GPU验证替代工作。完整[阻塞记录](evidence/rife-vp9-av1-2026-11-15/common-final-goal-blocked-2026-11-15.json)保留目标原文、核查与解除条件。GPU不因进程退出自动恢复；须用户明确结束停止指示并恢复目标。下面的active/running表述均为此前历史时点。

**最新状态：用户确认正在游戏，GPU 测试保持停止。** 已停止经所有权核实的任务 Chrome 根进程42140，原长测 driver 于20:44:50以1退出并保留`failed`，没有恢复旧队列。用户 Chrome31460及游戏21356保留。CPU审计、退出检查和[部分交付](rife-vp9-av1-partial-delivery-2026-11-15.md)已整理；源码、测试、包README、模型、媒体及demo构建保持冻结。整体目标未完成，GPU停止不等于暂停全部目标；恢复GPU须等用户明确解除当前指示，不因游戏进程自行退出而自动恢复。

[中断感知审计](evidence/rife-vp9-av1-2026-11-15/common-final-competition-analysis-1794747125283.json)再次核对同`2f5e347c/fbaa5189`：非隔离SR完成1800.250秒、30.000278FPS、0丢帧，为当前唯一没有记录到游戏重叠的长期组。隔离SR原平均门槛通过（1800.027秒、29.936773FPS），但累计丢帧108、与20:24:55启动的游戏重叠，不计入干净长期资格。非隔离RIFE在368.120秒被中断，原报告`validation=false/summary=null`；隔离RIFE及360p组合双环境均未执行。原六组矩阵未通过，干净资格为1/6。

[完整停顿分析](evidence/rife-vp9-av1-2026-11-15/common-final-stall-detail-1794747270053.json)纠正早先进度观测的约1455秒定位：隔离SR的连续零新增提交区间实际为1439.899–1441.956秒，共2.057秒；期间仍新增57次增强、PCM消费接近实时，有效AI计数仍增长。1756个约一秒窗口中6个低于28.5FPS，完整1440–1470秒块为27.637022FPS；最后两个完整30秒块恢复29.997420/29.986419FPS。累计丢帧含initial的1帧，观察期新增107帧。全卡遥测按游戏创建时间分段只证明负载上下文，未测逐进程GPU使用，不能归因游戏造成全部停顿或排除SDK自身问题。所有停顿仍计入wall FPS，未放宽预算、迟到阈值和门槛。

[退出快照](evidence/rife-vp9-av1-2026-11-15/common-final-cleanup-1794747252209.json)确认任务Chrome/Node及4189、4190、4173、5173–5175监听端口均无残留。后续五组的[恢复条件与待验证清单](evidence/rife-vp9-av1-2026-11-15/common-final-remaining-long-plan-2026-11-15.json)只作准备，尚未启动。720p完整组合及持续1.25倍速四份短测失败继续保留；VP9/AV1技术接入通过当前Chrome专项验证，公开WASM仍restricted；总release readiness仍失败。下面保留各阶段历史时点，旧`running/pending`描述以本段最新状态为准。

**19:04 共同最终验证接续**：三阶段共同冻结源码 `2f5e347c08def6d1cc6fd04532b89280f5860a86ecfedbeab81c30a3753daf70`，demo build `fbaa5189eb9739b5949d26b979d3f9fd28fdc3cb2ea0abe0bbdb312017e12e19`，重新计算与 [identity](evidence/rife-vp9-av1-2026-11-15/common-final-short-1794740325854/identity.json) 一致。相对 AV1 v2 阶段最终修订新增可运行 fixture 生成脚本及对应包文档，模型、AI 算子和 renderer 不变；相对启动 c917 的实现差异已按各阶段记录，不能沿用旧长测资格。当前 [共同短测队列](evidence/rife-vp9-av1-2026-11-15/common-final-short-1794740325854/status.json) 已通过类型/build、933单元/132文件、35质量、28release、21包边界及两类WASM审计，VP9/AV1/AI和数值门禁串行运行。正式长期尚未启动，冻结源码/测试/包README/demo产物不再修改，仅更新独立证据和任务文档。

只读预检确认队列电影步骤仍使用仅支持WebM的旧FFmpeg，实际Sintel MP4被拒绝。原队列和预检失败保留，不记为电影解码失败；[独立补跑准备](evidence/rife-vp9-av1-2026-11-15/common-final-continuation-preparation.json) 使用已安装在项目内的完整FFmpeg，复制当前播放工装且仅替换只读媒体预检工具，不改SDK或媒体。待原队列退出并确认GPU无竞争后补电影与奇数24FPS，再按同共同指纹核对原六档和固定300秒门槛，达标后执行新1800秒矩阵。新组合/持续倍速保留失败；VP9/AV1可发布仍restricted。

**共同短测接续进展**：共同修订的VP9 22/22、AV1 24/24、AI 22/22 Chrome、renderer真实像素、算子/完整双模型/场景门禁均通过。原三档六组40秒约30/60/60FPS通过。720p RIFE双环境300秒为59.984716/59.982241FPS、PCM约实时、累计renderer丢帧2/1、异步GPU错误0；固定短窗口/尾段精确限值待汇总。新720p完整组合41.636984/34.474261FPS、持续1.25倍速43.149415/42.777942FPS均低于57，全部保留为性能失败，音频错误与GPU验证为0。

原共同队列以`failed`结束于电影metadata预检，原[preflight-failed](evidence/rife-vp9-av1-2026-11-15/common-final-short-1794740325854/movie/preflight-failed.json)保存。确认旧任务Chrome/Node/GPU进程退出后，新[同修订补跑](evidence/rife-vp9-av1-2026-11-15/common-final-remaining-1794741950623/status.json)启动（exec session71097），补电影六组、odd24四组、f32 reference/原输入三phase parity/完整模型校准、最终120样本节点on/off和SDK CPU/query插桩on/off，媒体/模型/播放合同不变。独立工装首个生成语法错误已在[记录](evidence/rife-vp9-av1-2026-11-15/common-final-continuation-syntax-attempt1.json)保留并修正，启动GPU前syntax通过。正式长期仍未启动；现有失败不重新标为通过。

**19:38 正式共同长测启动**：同修订补跑全部以0退出，完整[短测汇总](evidence/rife-vp9-av1-2026-11-15/common-final-short-analysis-1794742674230.json)绑定同 `2f5e347c/fbaa5189`：原六档、movie六组、odd24四组、完整数值/校准、120稳态节点profile on/off与真实SDK CPU/query插桩对照均通过；新四组性能失败保留。双环境300秒固定限值逐项通过：非隔离/隔离59.984716/59.982241FPS、低于57的一秒窗口各1/294、丢帧2/1、尾60秒滚动检测p95最大0.70/0.90ms，完整30秒尾块均≥59.805740FPS，真实PCM≥97%，错误为0。旧renderer基线不能作为完整版本优化因果，不放宽原阈值。

确认无其他headless/GPU测试后，19:38:25启动全新[原六档各1800秒有效AI矩阵](evidence/rife-vp9-av1-2026-11-15/common-final-long-driver-1794742705612.json)，输出`common-final-ai-longruns-2f5e347c-1794742705612`，exec session94666。无controls/loop/自动降级，原0.6预算和50ms迟到阈值保持；当前只处于running，不把进度当通过。源码/测试/包README/demo构建冻结，只更新独立任务/证据文档与只读分析。总release readiness按[实测日志](evidence/rife-vp9-av1-2026-11-15/common-final-release-readiness.log)仍因Chrome latest-1、通用播放长期矩阵与Docker证据缺失失败；VP9/AV1继续restricted。

**共同长测首组已验收，整体仍running**：[首组独立曲线审计](evidence/rife-vp9-av1-2026-11-15/common-final-long-analysis-1794744599299.json)确认720p30 SR x2→2560×1440非隔离有效AI1800.250秒、平均30.000278FPS、真实增强54007、PCM实时率99.999389%，源码/build首尾一致；renderer dropped/invalid/fallback、audio underrun/overflow、异步GPU验证、epoch回退与有效区间阶段缺失均0，无controls/loop/排除区间。这里只确认1/6，隔离SR正在运行，其余四组pending，不将部分矩阵标为全部通过。进度JSON曾遇写入竞态，独立读取加重试后得到正常快照；错误读取不是播放归零或性能失败，原最终报告未改动。

**隔离SR出现停顿，原判定待最终报告**：约1455秒采样时renderer累计丢帧从5跳到108，之后最近窗口恢复约30FPS。独立[停顿后观测](evidence/rife-vp9-av1-2026-11-15/sr-isolated-stall-observation-1794746100162.json)在1585.762秒记录ready、GPU分配94,319,812bytes、真实PCM/音频0 underrun/overflow、invalid/fallback为0；只发现1个headless测试Chrome，用户Chrome31460保留。全卡遥测37%/7370MiB/116.35W只反映观测时整个系统，不能倒推停顿原因或声称为SDK独占资源。等待原完整曲线与5秒GPU记录定位窗口，不排除停顿、不修改预算/阈值、不重测覆盖，不只用全程平均称稳定。整体仍1/6通过、其余running/pending。

**当前资格说明**：真实canvas像素检查发现旧renderer shader使用WGSL保留字`filter`，异步验证错误未被原SDK计数工装收集；GPU输入还未写入呈现uniform且Y方向颠倒。所有旧原始通过/失败、profile、媒体和报告保留，独立完整模型数值结果仍是其对应修订的证据；c917/d09b/79ca的提交FPS不能作为有效画面播放的最终长期资格。修复后的共同源码/build需要新短测与1800秒报告，未开始长期测试，不恢复旧进程。

## 基线与约束

**接续源码核对**：当前指纹`4bbff76d410eb989f969220a249e54ffca0940bf91a11128615be4cf844b72a4`。与已完成AI短测`cf675f1d`的差异是阶段二新公共WASM注册合同/播放器选项、libvpx工厂及测试、VP9轨道位深一致性验证；AI模型及renderer未再次修改。当前无本任务Chrome/Node/GPU测试残留；旧长测不恢复。此后实现将另建最终共同指纹，旧报告继续按原修订保存。

**17:50 AI适用验证完成，推进VP9实现**：同cf675f1d的GPU参考双环境300秒以0退出，已确认无headless Chrome残留。[当前有效renderer检测路径对照](evidence/rife-vp9-av1-2026-11-15/presentation-detection-comparison-1794736254801.json)：非隔离/隔离GPU参考59.938931/59.914911FPS、尾60秒滚动检测p95最大5.900000/4.960000ms，平面60.002196/60.005855FPS与0.600000/0.820000ms；低于57窗口从3/295、2/294降至各0/295，采样初值后renderer丢帧从1/2降至0/0。仅检测采样后端不同，不声称全部版本或统计显著性因果。AI技术实现/完整数值/画质/生命周期与适用短测已完成；新组合/持续倍速性能失败、原六档长期及可发布状态继续pending。维持AI→VP9→AV1实现顺序；后续Core接入会改变指纹，为让最终长期报告绑定共同最终源码，正式1800秒矩阵在三阶段实现后统一冻结执行。已准备的`presentation-run-long-cf675f1d.mjs`和`presentation-audit-long-cf675f1d.mjs`未执行，不能在新修订直接启动旧硬编码driver。cf675f1d短测冻结现结束，仅在此后开始阶段二类型/测试先行修改。

**17:40 短测完成**：`presentation-final-short-1794733708924`结束为`completed-with-performance-failures`，所有非性能门禁通过。[精确尾段汇总](evidence/rife-vp9-av1-2026-11-15/presentation-short-analysis-1794735571870.json)核对所有源码/build首尾一致：RIFE双环境300秒60.002196/60.005855FPS、丢帧0、低于57FPS窗口各0/295、尾60秒滚动检测p95最大0.600000/0.820000ms，原固定绝对限值逐项通过；完整30秒尾段也均约60FPS。原三档六组、Sintel六组、奇数24FPS四组和SDK CPU/query插桩对照通过。新组合44.020652/34.397488FPS、持续1.25倍速43.962889/45.211545FPS失败不变；后者所有60个一秒窗口均低于57，不能用短测平均或零丢帧改判。确认无其他headless Chrome后，当前renderer的GPU检测参考双环境300秒已启动，统一输出`presentation-gpu-reference-300-cf675f1d`，exec session53043；长期未启动。汇总工装保留原文件，新增精确30秒边界版SHA`c417476338a2b16de8bb5e1d1635bfb84f240c3be663e79b4d6c9b12d7a2c557`。

**17:23 接续核对**：重新读取任务附件、AGENTS与指定文档，实际源码仍为`cf675f1d00d729b9a086898c2a5a5a5320ac4ea47be3be1ecec4bc6c44f40789`，未恢复旧长测或另启GPU测试。当前短测队列前16个门禁通过，原三档双环境40秒分别约30/60/60FPS通过；720p完整组合双环境44.02/34.40FPS失败，原报告不改判。队列继续300秒稳定性、独立持续倍速、电影与奇数24FPS，长期尚未启动。只读核实现有VP9时确认Core仍仅注册VP8且拒绝带音轨WASM候选，Worker已有VP9类型但生产默认审查门禁拒绝restricted资产；这些是下一阶段需要实际接通的边界，未当作已经实现。

**17:11 验证进展**：冻结cf675f1d/2ee9b0b9后完整Chrome22/22通过（`pcm-reservation-chrome-ai.log`，run`2026-11-15T09-07-50.768Z/ai`），质量35、release28、19包边界与7资产审计通过。`presentation-final-short-1794733708924/status.json`串行队列已启动：真实renderer6项像素、原始Sintel原生+完整SDK保护on/off三时点、算子、完整SR、完整RIFE默认与f32 reference、三个原输入尺寸×三phase完整帧/中间f32张量等价、完整模型校准与平面门禁均通过。新自然截图位于`natural-observation-1794733769195`，保护on/off在25.5秒均显示正确屋顶场景，10.5秒显示真实片头，41.17秒显示片名沙漠；已人工复核，未赋自然视频PSNR/SSIM，也未作为持续FPS证明。场景结构画质门禁已通过；后续profiling/真实播放仍在串行执行，长期未启动。

**17:08 参与修订冻结**：源码`cf675f1d00d729b9a086898c2a5a5a5320ac4ea47be3be1ecec4bc6c44f40789`，demo build`2ee9b0b96920f8248e8c3d0bfa2f6fba7cd13a6e9a0b6e8ee39a26a3c8bb2136`。相对ec015892修订的变化为renderer恢复释放已完成保留帧、spatial reset/过期SR结果、25.5秒双环境像素夹具、启动PCM holdback和异步输出预留；完整模型不变。当前完整类型检查及866单元/121文件通过，聚焦Chrome4/4通过，完整22项执行中。独立新工装及身份清单为`presentation-final-short-1794733708924/identity.json`，该修订源码/测试/包README/demo build停止修改；只更新任务/证据文档。短测队列尚未启动，长期未启动，VP9/AV1未实现。

**17:06 更新**：864单元/121文件及完整类型检查通过后，Chrome再次21/22；同一非隔离电影Seek由ready死锁进展为`AUDIO_BUFFER_OVERFLOW`，原报告`2026-11-15T09-00-05.678Z/ai`保留。发现AudioDecoder先dequeue、后PCM输出，原队列值不代表在途输出；`pcm-reservation-before-unit.log`复现预算2却解码30包。现预留至AudioData到达，held+在途受原预算约束，reset/flush/close清空；Codec preroll整包无输出用可选`onSkippedPacket(epoch)`释放，不在Core识别Codec。`pcm-skipped-before-unit.log`保留失败，最终Core163/28、decoder86/8通过；需本修订Chrome与完整类型复核后再冻结。

**16:59 更新**：完整类型检查及862单元/121文件曾通过renderer恢复/SR epoch修订；新Chrome结果21/22通过，两项真实device.destroy均无GPU验证错误。非隔离25.45s电影Seek仍停在ready、PCM7199帧/8个槽且不足150ms；原报告为`.release-tmp/chrome-windows/runs/2026-11-15T08-54-13.994Z/ai`，未改判。补出真实pendingMessageBlocks计数复现`pcm-startup-before-unit-attempt2.log`（第一次fake静态为0不能复现，保留），在原decoder预算内允许启动holdback补足，不降150ms门槛或增加容量，并补预算/暂停边界；Core162/28通过。当前修订类型、全仓计数和Chrome需重新验证，未开始长跑。

**16:52 复核与修复**：`gpu-presentation-chrome-ai.log`的19/21结果及两个失败原样保留。10.5秒原生参考PTS=10.5确为黑底“The Blender Foundation presents”，与SDK失败截图一致，因此此前“Seek陈旧片头”仅为误判推测，未证明解码/AI缓存故障。新的双环境canvas门禁使用原生已核实25.5秒明亮屋顶场景，保持>5%门槛，原10.5秒继续留在三时点视觉对比。SR跨设备提交缺口由已完成输出在render loop等待时隙触发；Core在lost/rebuilding时停止并释放保留/在途帧，ready恢复尊重用户暂停。另补SR reset传播与fence后过期结果释放。新增失败优先证据为`device-recovery-before-unit.log`和`sr-epoch-before-unit-attempt2.log`；第一次根目录vitest还误扫描历史rollback副本、SR第一次mock缺createView，失败工装均保留。最终Core160/28和postprocess129/17通过；全仓计数、类型及真实Chrome仍待本修订验证。

启动源码指纹 `c917d28410df05d8068942576365515f773a008ab0ebbea5ed63e218a4f05880` 与上一轮一致。未提交修改、模型、原始报告和旧失败全部保留；不恢复旧六组长跑。当前计数记录为813单元/117文件，实际复核待运行。启动快照见 [startup-baseline.json](evidence/rife-vp9-av1-2026-11-15/startup-baseline.json)。用户Chrome PID31460保留，未发现本项目测试Chrome/Node或4173/4189/4398监听。

所有新数据在项目内；工具命令通过 `windows-chrome.ps1 -TaskCommand`。Chrome强制headless、静音、BelowNormal；真实AudioWorklet/PCM继续运行。GPU严格串行，每次启动前检查进程；用户要求降载时立刻停止或降低GPU负载。最终长测冻结指纹范围和demo产物，独立证据文档允许更新。

## 固定验收规则

**当前renderer的归因补充**：旧SDK基线renderer无效，因此保留旧原判定和事前固定数值限值，但旧/新SDK提交差异不能单独证明RIFE优化。当前cf675f1d的`planar-preferred`300秒已完成后，短测队列全部结束且无其他GPU测试时，补同源码/build/媒体/预算/静音/1倍速/禁止降级与Seek的`sceneCutDetection:'gpu'`双环境300秒参考。两者仅检测采样后端不同，用于当前有效renderer条件下的检测路径归因；不重新放宽原绝对限值，不把该路径比较称为完整旧版本A/B。原修订独立完整模型GPU profile与数值仍按各自身份保留。

完整Practical-RIFE4.25、完整RT4KSRx2、实际输入尺寸、f32参考、原数值误差门槛、50ms迟到阈值和音频主时钟保持。不得用缩小模型输入、小模型、重复/混帧、普通播放或放宽预算冒充性能通过。

60FPS平均成功提交门槛57FPS，PCM实时率≥97%；记录一秒短窗口和完整五分钟/尾部区间、停顿、丢帧、无效帧、资源和操作排除区间。每个正式长期档位各1800秒有效AI，禁循环Seek；1.25倍速使用至少2250秒加余量媒体。保护保留源帧不计真实插帧，后续真实SR可独立计增强。

**优化前稳定性规则已固定**（2026-11-15，本轮双环境300秒基线c47fe558，生产检测/调度/数学算子未修改）。同媒体、原0.6预算、headless静音、1倍速、禁止降级/循环Seek/控制操作，各环境重复300秒：

| 指标 | 非隔离基线 | 隔离基线 | 本轮改善门槛 |
|---|---:|---:|---|
| 全段成功提交FPS | 58.6619 | 59.0770 | 两种环境≥59，且不得低于原57门槛 |
| renderer丢帧/分钟（采样初值之后） | 7.9731 | 1.5958 | 各自减少≥50%：≤3.9865 / ≤0.7978 |
| 一秒窗口低于57FPS数量/总数 | 22/296 | 12/295 | 占比各自减半：≤3.7162% / ≤2.0339% |
| 最后60秒的滚动检测p95最大值 | 4.8000ms | 5.3300ms | 各自减少≥25%：≤3.6000 / ≤3.9975ms |
| 最后约60秒FPS | 59.9695 | 60.0110 | ≥59.5，所有完整30秒尾部区间≥57 |

同时保持PCM≥97%、音频underrun/overflow为零、renderer fallback为零；改进门槛不能替代1800秒长期证明。窗口按成功提交计数和实际wall间隔，缓冲时间不作为可排除操作。检测p95是最近240次调用的滚动值，使用尾部最大值作固定比较统计，不伪装成全程全部检测的p95。尾部stall原始记录只保留最近3600个呈现间隔，不能称其为全局最长停顿。

基线原始报告及 [完整分析](evidence/rife-vp9-av1-2026-11-15/sdk-baseline-analysis-1794724124520.json)保留。源码、模型、媒体、窗口和采样逻辑身份须一致，仅待优化代码不同；不在优化结果出来后降低门槛。原六组长期报告仅作为历史能力，不能替代本轮比较。

## 阶段一：AI

技术：实现及同源码数值/画质/生命周期完成；性能：当前6d0e修订原六档及A固定长期条件通过，C双环境通过原平均门槛但存在持续低速，B非隔离音频欠载失败；可发布：不授予完整AI性能或整个SDK发布资格，具体范围见本修订报告。

- [x] 读取指定规范/文档，核对当前源码、已有成果、进程与模型/媒体身份。
- [x] 改造节点profile：不可覆盖、输出参数、实际timestamp探测、首次编译/预热/≥100稳态采样、真实不同运动帧、代表性phase、CPU/GPU/读回/上传成本和插桩开销。完整当前归因汇总见[rife-round2-acceptance](rife-round2-acceptance-2026-11-15.md)，短测对照尚待整体汇总。
- [x] 同条件真实播放基线及量化稳定性门槛固定。
- [x] 先复现夹具/失败证据，再按热点优化，保留完整模型数值、奇数尺寸和生命周期合同。完整f32连续tap方案已通过，未接入的实验及性能失败保留。
- [x] 灰度硬切/闪光/曝光渐变/快速运动/遮挡/局部运动/细线字幕/连续切换与Seek真值和自然视频证据。12类×3尺寸独立真值及自然三时点观察已保存；运动/遮挡原模型误差不宣称全部解决。
- [x] 原六组、新720p组合两组、持续1.25倍速RIFE两组短测；24FPS、奇数尺寸、H.264/AAC电影、Seek/开关/暂停/EOS/源替换/故障/两种降级配置。28份真实播放报告24通过/4原性能失败，22项Chrome生命周期回归通过；失败不冒充达标，长期仍待完成。
- [x] 受影响GPU完整数值门禁、类型/构建/单元/Chrome回归；达标档位同最终指纹各1800秒长跑，失败档位保留瓶颈与可用边界。
- [x] 归因、画质、实际档位、资源、身份清单、API/README/CHANGELOG/兼容说明；整体B/C性能与公开验收仍未完成。

## 阶段二：VP9

**18:21 阶段二适用验证完成，开始AV1**：最终冻结`b2e73cee51a9d897cdc6f7cefdf10d3e3b6f4bc08c2c7be1e50819c6898d5032`的[22项Chrome报告](evidence/rife-vp9-av1-2026-11-15/vp9-final-1794737881941/report.json)以0退出，源码首尾一致。profile0/2×隔离/非隔离各30张完整visible平面与实际Chrome软件参考SHA零差。320×180、30FPS VP9+Opus各40秒连续提交29.915128/29.910557FPS，真实PCM率99.979507%/99.964230%，renderer丢帧/invalid/fallback和音频underrun/overflow均0。奇数641×359、连续Seek/源替换/EOS、默认审查零下载与真实threaded失败→SIMD通过。892全仓单测、35质量、28release合同、完整类型/构建及VP9三资产audit通过；旧请求错误与工装失败全部保留。技术接入完成；这里只证明对应小尺寸40秒性能，不承诺720p或VP9长期性能；发布仍restricted，法律审查、独立clean-room重建和threaded host glue未完成。阶段二冻结结束；三阶段最终共同修订仍需回归与AI正式长测。

AV1构建准备锁定dav1d1.5.4/`54706fc6bc0cdecab7e9593974a4039cc038fca7`，Emsdk4.0.15、本地Meson1.7.2/Ninja1.11.1.3均在`.release-tmp/tools`，Python仅只读使用已安装程序，下载/cache/config全部在项目。此时仅源码获取与工具安装，不宣称已有AV1 WASM。

**18:16 当前实测**：Core171、libvpx32（含10工厂测试与两项真实特殊包测试）、策略36通过；完整全仓自动重计892测试。Chrome20项接入/实际I420/I420P10与独立软件参考逐帧SHA全部通过，后续22项矩阵21通过/1 `ERR_NO_BUFFER_SPACE`环境请求失败原样保留，不改判为通过；两种环境各40秒VP9+真实Opus连续播放通过，逐项最终指标待汇总。工装首轮等待暂停状态下未启动的frame pump已停止并记录，无解码判定；第二轮使用sessionEpoch错误断言和开发Worker缺COEP均保留，修正后20项通过。superframe的首个假设“两可见输出”不适用于libvpx，改用真实压缩key清除show_frame构建不可见参考+可见delta，最终全plane SHA零差；show-existing profile0/2、>2^32us PTS、20次reset/flush与损坏输入通过。原深比较逐字节Vitest耗时超时改为同样零差SHA比较，不改数值或性能门槛。当前完整类型检查还有新工装outputSampleRate可空的严格类型修正，正在复核，长期未启动。

技术：阶段一适用验证后开始类型/测试先行接入；性能：未验证；可发布：restricted，缺审查及threaded host glue不得宣称通过。

- [x] 核实现有libvpx切片/MXWF/Worker/manifest/审查/Core控制器，避免重复实现。
- [x] 公共声明/工厂/门禁、能力/策略/Core候选；Native普通播放优先，实际验证WebCodecs帧路径优先，WASM后备，原子回退与旧epoch清理。
- [x] 仅进入WASM才检查Threads/SIMD/SAB/Worker；线程失败回退SIMD/single；生产只声明审查合格资产，内部restricted工装明确隔离。
- [x] profile0/2元数据、8/10bit像素/VideoFrame格式、奇数plane/stride、superframe/show-existing、flush/EOS/连续Seek/源替换/Worker/初始化故障、有无音轨、当前Chrome隔离/非隔离SDK全链路。
- [x] 10bit与HDR独立状态、WASM审计、发布边界、公共示例与文档；发布仍restricted，不是审批完成。

## 阶段三：AV1

**18:42 第三阶段实现与实际像素进展**：dav1d1.5.4/固定commit的single/SIMD真实WASM及公共工厂/Core接入完成初版；通用MXWF移入decoder-wasm公共入口，VP8/VP9原入口兼容。独立目录重建single/SIMD的SHA完全相同，线程实际构建但14项host imports缺glue，已排除运行时声明。Main8bit420、OBU/av1C边界、真实MP4/Matroska各single/SIMD、20次reset、>2^32us PTS、641×359plane/有界内存和真实10-bit/grain拒绝共34测试通过，Core172与全仓类型/构建通过。独立Chrome首批6组MP4/WebM/odd×双环境全visible平面SHA零差，源码首尾一致，记录在`av1-1794739140324`；24项完整SDK/音频/回退矩阵进行中，尚未当作最终通过。详见[AV1验收](av1-dav1d-acceptance-2026-11-15.md)。最终AI长测仍待共同源码冻结。

**19:00 第三阶段适用技术验收完成**：v2完整24项Chrome以0退出，源码首尾`eebc5582d536da648a1f3065ff7116c124020a3d3a0a16f6af0c5f64f9a21493`。同一矩阵像素/色彩、MP4/WebM/odd、SDK回退/Seek/源替换/EOS、AAC/Opus、Native/WebCodecs优先及默认审查零下载通过。320×180、30FPS、双环境各40秒提交29.906084/29.892051FPS、真实PCM99.999250%/99.952328%，renderer dropped/invalid/fallback与audio underrun/overflow均0。原色彩6失败报告和首版WASM仍保留；v2输出明确未指定SDR默认BT709，已知不支持色彩/HDR拒绝。独立v2重建single/SIMD SHA一致，线程仍缺glue而排除。AV1单测40/8，全仓933/132、35质量、28release、21包验证与asset audit通过。增加可运行fixture脚本后准备共同最终冻结；正式AI长测尚未启动。

技术：实现与当前Chrome适用验证完成；性能：已测小尺寸40秒达标，不承诺720p/长期；可发布：restricted，法律审查与独立机器重建待完成。

- [x] 核实当前Native/WebCodecs AV1与WebM/MP4解封装支持；锁定dav1d来源、许可证、专利说明与项目内可复现工具链。
- [x] 真实AV1 Main8bit4:2:0 WASM、MXWF、插件、Worker、候选原子回退、懒加载/缓存/hash/错误码。
- [x] single/SIMD/threaded独立构建验证，不可用变体排除；实际媒体像素、持续播放、Seek/EOS/损坏输入/有界内存与Chrome双环境。
- [x] 10bit/grain真实负面验证，SDR色彩独立参考；未验证HDR/其他色彩不声明。provenance记录commit/编译参数/imports/exports/bytes/SHA256，实际review restricted；法律审批未完成。
- [x] 公共API、包结构/README/CHANGELOG、浏览器限制、可运行SDK/demo和本阶段身份；共同最终身份待冻结。

## 最终退出

- [x] 按自动流程更新实际测试计数、运行相关发布/包/资产检查：1002单元/140文件、50质量检查与20个JS包结构；总体发布资格独立pending。
- [x] 保留不同修订和全部失败，本修订报告绑定source6d0e372b、build3f4d8a8e及同一模型/WASM/媒体；非隔离B欠载、C持续低速与旧失败均不覆盖。
- [x] 记录本修订Chrome/Node/服务/端口退出，不关闭用户浏览器；长期队列以1退出并保留completed-with-failures，独立退出检查通过。后续候选须单独记录其退出。

Firefox、物理Safari、移动端和物理屏幕/扬声器独立pending；FFmpeg整体解码兜底、WASM音频、流媒体与DRM不在必做范围。

## 进行中证据

- 新profile首个成功报告每路径120次有效输出，实际timestamp-query可用；完整RIFE GPU pass sum p50/p95=23.134/24.445ms，热点为最后两级转置卷积，CPU bind group均值0.322ms。归因方法/限制和原失败见 [工装说明](rife-round2-profiling.md)。节点报告修订36b21360不与后续SDK基线c47fe558拼成一次通过。
- SDK基线使用c47fe558、原0.6预算、完整RIFE、实际720p30长素材、静音真实PCM、禁降级/禁循环Seek；两种环境各300秒已完成，改善门槛见上表。新runner支持独立持续 `--rate=1.25`；已修正旧runner在 `--loop=false` 时跳过短测FPS失败判定的问题，门槛保持57FPS/97%。
- 当前类型检查、demo生产构建和postprocess94测试/14文件通过，新增profile4项质量合同通过；全仓自动计数更新待后续实现。
- 独立解析真值夹具已保存 [scene-cpu-before.json](evidence/rife-vp9-av1-2026-11-15/scene-cpu-before.json)：灰度硬切RGB差0.196、广泛变化74.3%、chroma距离0，原检测漏检。曝光、快速平移、模糊、遮挡、局部运动与细线参考同时保留，尚未作为GPU/完整模型画质通过。生产检测/数学算子尚未优化。

## 第二轮后续实现与实际边界

- f32转置卷积默认连续tap布局已通过原完整上游门禁；65×67/641×359/1280×720真实运动的输出、flow/mask/features全像素误差均为0。组合中RIFE GPU均值从23.356ms降至19.582ms；共享内存卷积19.751ms、gather特化19.800ms没有整体收益，均保留为实验，失败日志未覆盖。
- 稀疏检测增加±4×2位移内的亮度结构匹配与平坦无彩色/曝光保护，端点预取保持完整wall检测统计和epoch/所有权合同。归一化解析场景、独立t=.5真值与motion/edge mask已落入测试夹具。GPU [attempt2报告](evidence/rife-vp9-av1-2026-11-15/scene-structure-gpu-attempt2/report.json)绑定9ca1351d，49项检测一致性及36项三尺寸完整模型画质/计数门禁通过。720p灰度硬切原完整RIFE PSNR17.6706dB/SSIM0.850585，保护MAE0/SSIM1；闪光/平移/遮挡等非切场景保持完整模型输出，全像素差0。其他PSNR/SSIM只是该解析参考的观察，物体交叉、快移及闪光的误差仍存在，不宣称普适画质通过。
- attempt1失败保留：phase未完全一致、固定像素频率在641×359采样混叠、f32未居中相关性消减误差。phase、归一化空间坐标与居中累积修正后重跑，原检测数值门槛2e-6/相关性2e-4未放宽。均匀灰场硬切与闪光/空白仍有歧义，保护不能推断区间内真实切换时刻。
- 当前自动计数837单元/119文件、35质量脚本通过。真实Chrome AI回归与后续计数更新仍待执行。独立GPU检测100样本p50/p95=3.1/3.6ms不能替代实际播放尾段检测p95。
- [short-matrix-scene-prefetch](evidence/rife-vp9-av1-2026-11-15/short-matrix-scene-prefetch/)绑定源码04ce92aa、服务build e5b734b6，各40秒禁控制/降级/循环：原六组通过，SR约29.99–30.01FPS、RIFE60.00–60.03FPS、360p组合60.03FPS；采样区间renderer丢帧0，真实PCM约100%。新720p组合非隔离42.7768FPS、隔离35.6005FPS，均失败，不能启动该档正式长期通过测试或改记为已达标。
- 新2320秒 `motion-1280x720-30-rate125-long.webm` 是压缩源连续时间戳remux，不靠播放器循环Seek，来源/命令/SHA保留在同名source JSON。独立60秒持续1.25倍速测试已启动；非隔离44.89FPS失败，隔离最终值待汇总。仅作为持续短测，不能称1800秒长期能力。
- runner在Chrome启动前独占创建报告目录，拒绝覆盖旧失败；报告绑定媒体SHA/长度/实际探测时长、工具身份、source fingerprint与服务build identity，结束复核build未变化。显式WebGPU CPU方法插桩不新增GPUfence/query或模拟音频，插桩与未插桩SDK实际播放对照尚待完成。

### 平面检测及固定300秒改善验证

实际WebCodecs VP8/I420/BT709帧110个稳态检测探测中，Canvas缩小读回p95约6.7ms，无收益；直接完整I420复制后稀疏检测p50/p95约0.4/0.7ms，复制p95约0.4ms。这些是独立采样方法探测，不是SDK FPS/audio通过。原ffmpeg工具不含IVF muxer，改由现有demux公共入口提取压缩VP8包；Node extensionless入口、工具路径及flush后关键帧约束失败日志保留，最终输入IVF与来源hash保留在项目内。

`PlanarSceneCutDetector`已实现完整coded平面复制、visibleRect采样、plane/stride/重叠边界验证、BT709颜色与中心对齐双线性chroma重建，两张身份/PTS/epoch网格、一块有界CPU缓冲、最多两个准备帧对，克隆只由检测器关闭。未知格式/颜色、10-bit/HDR、NV12或复制失败使用GPU；不会改变模型输入、预算或精度。CPU字节缓冲、samplingBackend与planarFallbacks独立报告。复制失败、关闭与旧epoch取消、changed PTS和边界有10项单元测试；实际 [范围/裁剪门禁](evidence/rife-vp9-av1-2026-11-15/scene-planar-gpu-ranges-crops.json)覆盖120个真实VP8解码帧、24项奇数/720p、有限/全范围及非零visibleRect案例，1LSB样本/原完整模型输出与计数门禁通过。nearest-chroma的首轮边缘偏差失败保留，修正后原1LSB门槛未放宽。`sceneCutDetection: 'gpu'`保留参考。

默认平面优先后，源码d09b2cb1、build ef140960的双环境300秒严格同条件验证正在串行进行。非隔离已完成：[固定改善分析](evidence/rife-vp9-av1-2026-11-15/optimized-planar-stability-analysis-1794727712607.json)显示59.998536FPS，采样初值之后丢帧0，低于57FPS的一秒窗口0/295，尾60秒检测滚动p95最大0.7ms（原4.8ms），尾FPS60.0051；完整30秒尾窗口约60.01/60.02，PCM99.995%，音频0/0、renderer fallback/invalid0，所有事前固定改善门槛通过。renderer累计1个丢帧发生在初始快照之前，报告不删除该记录。隔离最终结果待完成；本记录不代替1800秒长期能力。30秒边界只在相邻1秒累计计数之间线性插值，不称为物理扫描或精确逐帧时间。

双环境300秒现已完成，最终[固定改善分析](evidence/rife-vp9-av1-2026-11-15/optimized-planar-stability-analysis-1794728094950.json)逐项通过：隔离60.001465FPS、采样开始后丢帧0、低于57FPS窗口0/295，尾60秒滚动检测p95最大0.730000ms（原5.330000ms），尾FPS60.004401，完整30秒尾窗口60.009527/60.005100FPS，PCM99.998002%。非隔离结果保持上述数值；两环境音频underrun/overflow、renderer fallback/invalid均为0，源码d09b2cb19b0e43920aea4a9ba988fcc36566933b0cafd61ae46b137bec3455df及build ef1409601fb571f49b9ce711390ba879b4d7fff08e89fe51669abbd6b2e62996在各自开始/结束一致。测试Chrome/Node和服务已经退出。此300秒改善验证仍不能替代1800秒长期证明；新组合与持续1.25倍速按同一修订重测。

同修订的新[720p组合双环境40秒](evidence/rife-vp9-av1-2026-11-15/short-combination-planar/)已结束，非隔离44.59FPS、隔离34.83FPS，仍未达57FPS原门槛，保留失败，不对该档开启正式长期通过测试。平面检测降低检测等待，但没有解决完整组合吞吐；旧GPU检测42.78/35.60FPS报告与本报告独立保存，单次短测差异不作为统计显著性结论。持续1.25倍速使用2320秒素材按同修订独立测试。

同修订[持续1.25倍速双环境60秒](evidence/rife-vp9-av1-2026-11-15/short-rate125-planar/)已结束：46.406564/46.652640FPS，PCM100.000332/99.998343%，音频0/0、renderer fallback/invalid0。真实插帧2481/2482，采样初值后renderer丢帧0/5；未达57FPS门槛，不能作为持续60FPS或1800秒通过。完整RIFE的7/8非端点合成负载仍存在，检测p95已降至0.50/0.46ms。

独立同队列提前SR提交[实验第二轮](evidence/rife-vp9-av1-2026-11-15/chain-submit-experiment-1794728661229.json)各120个稳态样本、交替执行顺序：完整720p合成加1440pSR平均31.752542→29.598333ms，p95 34.515000→32.035000ms，10个phase/不同运动输出全像素误差0。只验证这组实验输出与wall耗时，不包含SDK/audio/lifecycle通过，也不倒算播放FPS，未接入生产。首轮错误地把`readRgba8`访问函数当数组比较产生NaN，原失败保留；第二轮使用有界字节读回并销毁buffer。该收益不足以证明新档位达标，现保留适用边界，继续原档位与生命周期验收。

全仓自动重计847单元/120文件、35质量脚本通过，类型检查通过。新增双环境奇数24FPS/真实H.264-AAC Seek-EOS回归后，首次Chrome20项中原16项通过、新4项失败，原[日志](evidence/rife-vp9-av1-2026-11-15/planar-final-chrome-ai.log)及trace保留：正常最后PCM耗尽被Worklet记为一次underrun；Sintel音轨比视频提前约264ms耗尽，采样时钟停在51.946666s，队列尚余8帧，未进入ended。

先补终止通知、实际PCM计数不变的AudioContext尾段、暂停/倍速/Seek/旧epoch等6项音频单元和1项Core单元。原[6项音频失败](evidence/rife-vp9-av1-2026-11-15/eos-audio-before.log)保留；实现有序`end-of-stream`消息后audio48项通过。decoder flush成功且holdback全入队后才通知Worklet EOF，真实非EOF欠载继续计数。实际PCM耗尽后仅使用同一AudioContext计时剩余静音视频，真实renderedFrames不增加，不生成模拟PCM或切换媒体墙钟。[首次目标Chrome4项](evidence/rife-vp9-av1-2026-11-15/eos-chrome-targeted.log)均通过，无underrun/overflow。

继续检查EOS尾段暂停恢复，发现旧`play()`以decoder EOF阻止resume；现在直到真正输出ended前都可继续播放缓存尾段。新增Core暂停恢复断言的[两次失败](evidence/rife-vp9-av1-2026-11-15/eos-tail-resume-before.log)及[第二次日志](evidence/rife-vp9-av1-2026-11-15/eos-tail-resume-after.log)保留，修改后[13项Core音频测试](evidence/rife-vp9-av1-2026-11-15/eos-tail-resume-after-2.log)通过。Chrome电影回归进一步在真实PCM耗尽时暂停100ms，再以1.25倍速恢复尾段，确认PCM计数不增加，待最终复测。此修订包含EOS修复和测试/包README变化，不能沿用d09b2cb1作为最终交付指纹，后续最终报告重新绑定。

EOS修复完成后的最终短测冻结源码为`79ca3d2740d6af828ae54e075059d9f0b4412cb0f5c1394d9a80ae90a499d71e`。[类型检查](evidence/rife-vp9-av1-2026-11-15/eos-complete-typecheck.log)通过，[自动计数](evidence/rife-vp9-av1-2026-11-15/eos-complete-workspace-tests.log)更新为854单元/120文件全部通过。最终[串行短测队列](evidence/rife-vp9-av1-2026-11-15/eos-final-short-queue/status.json)已启动：Chrome20、算子/完整双模型/平面与结构画质/边界门禁、干净节点插桩对照、真实SDK CPU方法插桩对照、原档位与新失败档位复测、持续1.25倍速、Sintel电影、奇数24FPS。每项前核对无其他headless Chrome及冻结源码/build，期间不修改源码/测试/包README或正在服务产物；新性能失败不改判通过，不直接启动它们的长期测试。

该队列现已停止并保留`failed`状态：前述Chrome20、完整数值/场景门禁、节点on/off和SDK CPU方法on/off通过；原三档短测通过。新720p组合47.33/41.50FPS、独立持续1.25倍速47.27/47.10FPS仍低于57FPS原门槛。电影失败发生在播放前：本地FFmpeg构建只含WebM demuxer，不含MP4；[preflight-failed.json](evidence/rife-vp9-av1-2026-11-15/eos-final-short-queue/movie/preflight-failed.json)保留，不能记作电影解码失败或播放通过。

新的[剩余短测队列](evidence/rife-vp9-av1-2026-11-15/eos-remaining-short-1794730413325/status.json)仍绑定79ca/eeea，使用当前demux公共入口独立bundle作MP4元数据预检，媒体SHA与原始来源一致，实际duration52.209秒、854×480/24FPS H.264和48kHz双声道AAC；不改变播放器或捏造duration。原失败不覆盖。scratch runner/probe/bundle完整hash在`.release-tmp/chrome-windows/remaining-short-preparation-1794730413325.json`；准备工具首次esbuild定位失败已在工具输出保留，改用项目内已安装0.28.1后成功。

真实SDK GPU timestamp observer另行准备，不修改冻结生产源码。allocator部分失败、begin/finish/submit/map失败、未提交encoder在device destroy时清理和正常timestamp计算的[七项工装生命周期检查](evidence/rife-vp9-av1-2026-11-15/sdk-query-lifecycle-1794730526981.json)通过；这是mock资源测试，不是GPU或SDK性能通过。实际GPU query播放对照仍待剩余短测结束后严格串行运行。

79ca剩余短测已完成，movie六组24/48FPS、odd24四组约60FPS，源/build始终一致，见[eos-final-short-analysis-1794730811057.json](evidence/rife-vp9-av1-2026-11-15/eos-final-short-analysis-1794730811057.json)。真实SDK query对照60.004/60.465FPS，最近1024个155-pass计算命令GPU pass sum均值19.548/19.422ms；零query errors/skips/pending/resources，见[sdk-query-analysis-1794730943185.json](evidence/rife-vp9-av1-2026-11-15/sdk-query-analysis-1794730943185.json)。单次串行差异不能称统计显著或零开销，也不代表canvas有效像素。质量35、release28、19包边界、7资产审计通过，整体release仍缺Chrome/latest-1、通用播放long-run矩阵和Docker证据；日志`eos-prelong-*`保留。

随后自然视频参考核对发现SDK截图均黑：独立原生参考有图像，旧SDK截图只有字幕。[首次自然截图](evidence/rife-vp9-av1-2026-11-15/natural-observation-1794731130116/report.json)与失败原样保留，不能标作画质通过。首次HTMLVideo URL参考失败是内部测试server拒绝open-ended Range，改为读取原媒体Blob后成功；不是新增解码实现，也不替换SDK音频。

先补4项renderer单元并保存失败，[真实canvas六项原像素门禁](evidence/rife-vp9-av1-2026-11-15/gpu-presentation-before-pixels.json)失败，捕获保留字、无效pipeline/command异步错误；参数与shader修复后[第一轮](evidence/rife-vp9-av1-2026-11-15/gpu-presentation-after-pixels-attempt1.json)仍显示Y倒置，原误差门槛未放宽。修正UV后[第二轮](evidence/rife-vp9-av1-2026-11-15/gpu-presentation-after-pixels-attempt2.json)六项均≤1LSB，shader/resource验证错误为零。renderer20单元、全仓自动858单元/121文件与类型检查通过；GPUFrame接受rgba8unorm与数值/crop边界，首GPU帧无需先VideoFrame，统一所有呈现参数。新增有界异步GPU验收观察和首次真实PCM ack时延，公共API/README/CHANGELOG已更新。后续先验证实际电影画面与同最终修订短测，再决定适用长期档位。
