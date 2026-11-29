# RIFE 第二轮验收

v8：同一构建的 16 组×7 输出全字节一致；两种输入的 SR 全图 GPU 均值相对前参考下降约 25%。实际 B 双环境各 60 秒达到原门槛，但隔离仍有 10 个低速窗口。不继承旧修订的 A 或长期资格。 [v8 实现、对照和后续门槛](sr-deploy-spatial-pair-v8.md)。以下旧版本进度按其日期保留。

2026-11-29 v7：正式 source d8263af3…，20个发布包结构、1022单元/143文件、构建/类型通过；完整GPU数值及残差归因见[工程与筛选](evidence/rife-vp9-av1-2026-11-15/spatial-residual-engineering-and-selection-v7.md)。四个A的300秒观察已结束：非隔离默认观察期0丢帧/0低速窗口，隔离默认3丢帧/4低速窗口、同环境参考0/0，相对A失败。因此同源码长期不启动，原始配对和原条件保留，其他专项在[串行队列](evidence/rife-vp9-av1-2026-11-15/spatial-residual-formal-v7-1795914889952/status.json)继续。

2026-11-29：新四例 A 运行门禁均通过，非隔离严格配对仍失败，隔离配对通过。全修订长期资格为否。见[各组尾段、相对丢帧及 GPU 候选结论](evidence/rife-vp9-av1-2026-11-15/v6-a-and-codec-evidence-2026-11-29.md)。

2026-11-29 最新：v6正式短45/46，GPU参考非隔离一次真实欠载及A额外稳定性/相对条件失败，当前源码未获得1800秒资格。B双环境60秒约60.0063/60.0046FPS、C持续300秒约59.8912/59.9447FPS满足原平均门槛，原六档/电影/odd24/完整数值/画质/生命周期/资源与Codec专项均通过；旧失败和两C低速窗口分别保留。[失败与有界诊断](evidence/rife-vp9-av1-2026-11-15/audio-refill-failure-review-2026-11-29-v6.md)记录CPU/GC、GPU完成等待及未确认的系统负载，整体active，不从诊断通过重判正式A或拼接v5长期。

2026-11-28 当前新源码为v6 `f0b2525f…` / demo `7e898c23…`，共享PCM正常消费反馈及实际消费后恢复有界前读已实现，1021单元/143文件与工程/资产审计通过。用户已结束游戏，[46任务新资格](evidence/rife-vp9-av1-2026-11-15/rife-audio-refill-formal-v6-1795880841789/status.json)串行执行中；音频观察on/off共四个60秒环境个案已通过。当前源码尚无1800秒资格。

v5旧长期已终态failed：[严格部分审计与实际三图复核](evidence/rife-vp9-av1-2026-11-15/rife-submission-long-partial-review-2026-11-28-v5.md)确认非隔离360p组合和两环境720p RIFE各1800秒资格通过，RIFE同时满足原固定A长期条件；隔离组合14次欠载失败，SR750.410秒中断、后五例未执行。原低速/丢帧、源码/模型/构建及退出保留，不能拼接v6或称十例全部完成。下方结果属于各自修订。

2026-11-22 本修订结论：Windows Chrome158.0.8127.36 / RTX5070，source6d0e372b…、demo3f4d8a8e…。十组各1800秒有效AI已结束，9/10通过；原六档与A全部固定长期条件通过。B隔离59.981458FPS通过，非隔离59.874456FPS因真实音频欠载1次失败。C持续1.25×两环境59.226345/58.970938FPS通过原平均门槛，低速窗口107/1767、186/1764，最长连续低速13.306/68.277秒，不能承诺全程稳定60FPS。完整[报告、资源与身份](evidence/rife-vp9-av1-2026-11-15/source-feature-final-2026-11-22-1795279954773/delivery-final.md)和[完整窗口/退出复核](evidence/rife-vp9-av1-2026-11-15/source-feature-final-review-2026-11-22-v1.md)已保存；整体active，绑定复用候选未采用，旧失败与restricted状态保持。以下记录是各自历史修订。

11-21 最新：采用完整 f32 的不可变源帧 encoder 复用，两个 owner 按 epoch/尺寸隔离；保留26项专项、原失败、36项零差和实际120样本 GPU改进。独立候选 B/C 双环境短测达到57FPS平均与实际draw门槛，隔离C仍有一个56.96FPS窗口；没有新1800秒资格。[当前任务](rife-vp9-av1-tasks-2026-11-15.md)记录新共同源码工程与正式门禁。计时已改为同一页面快照边界，原v3 A相对/C失败保持；A固定绝对/相对改善重新实测。下面记录均为历史身份，不继承为新正式结果。

11-16 03:06最新身份为source`78b70340…`、demo`bf0e5fab…`，957单元/135文件通过；真实PCM交接候选采用后已开始唯一串行生产短测队列。先前8bba修订固定300秒改善通过，但电影SR非隔离真实欠载阻止正式长测；新720p组合及持续1.25x均未达到57FPS。当前修订1800秒资格尚未建立，旧2f5e长期5/6不继承。完整终态、候选受控/自然结果和当前队列见[检查点](evidence/rife-vp9-av1-2026-11-15/checkpoint-clock-wakeup-2026-11-16.md)；下方日期化记录保留历史。

2026-11-15，Windows Chrome 157.0.8103.51 / NVIDIA RTX 5070。技术实现已进入冻结验证，长期资格尚未完成，720p完整组合与持续1.25倍速目标仍未达到。用户明确结束游戏并要求继续，当前目标active，原三阶段范围保持，未标完成。

**11-16 00:02 当前长期资格4/6，队列failed**：非隔离360p组合出现1次真实AudioWorklet underrun，违反固定零音频错误门槛。459.112秒[现场与停止记录](evidence/rife-vp9-av1-2026-11-15/both-non-isolated-audio-failure-stop-1794758527635.json)保留实际PCM/时钟/缓冲，核实精确case父Node后只停止其headless根，Node保存部分曲线与原failed报告并以1退出。隔离组合未执行；不将部分时长记成1800秒、不给原失败改判。用户Chrome保留，源码/build首尾未变。接下来分析此独立音频问题及已准备的模型队列/时间轴探测，整体未完成；以下running段落均为历史状态。

**23:55 原能力长期资格4/6**：[全曲线审计](evidence/rife-vp9-av1-2026-11-15/original-capability-long-audit-1794758118484.json)确认隔离RIFE1800.986秒、59.881087FPS、中间帧53587、PCM99.999741%，6丢帧、8/1764低于57FPS窗口、最低25.291829FPS、零提交窗口0。最后60秒59.995837FPS，完整最后30秒60.002769FPS，尾检测p95最大0.725ms。音频/GPU/renderer invalid/fallback错误0；全段实际倍率1、epoch、真实AudioContext/AI阶段/尺寸及两模型身份通过独立复核。资源分配由569,203,364增至572,889,764bytes，不称恒定。1088.761–1092.857和1721.868–1725.986秒的低速完整保留；单点系统负载不证明原因。非隔离360p组合正在1800秒长测，隔离组合pending，源码/build继续冻结；4/6仅为原能力资格，目标A相对失败及B/C性能失败不改判。以下3/6等为历史观察。

**23:24 最新长期资格3/6**：[非隔离RIFE审计](evidence/rife-vp9-av1-2026-11-15/original-capability-long-audit-1794756292285.json)验证同源码/build有效AI1800.301秒、59.999967FPS、中间帧53649、PCM99.998778%，实际输出1280×720。所有丢帧/音频/GPU/renderer错误均0，低于57及零提交窗口0，最低采样窗口58.106842FPS，尾60秒60.000538FPS，完整最后30秒60.007922FPS，尾滚动检测p95最大0.60ms。硬切保护360对不计真实插帧，GPU分配保持569,203,364bytes。隔离RIFE已启动，其余两组pending，exec session43967活跃；新performance目标、检测相对失败与旧矩阵仍保持原判定。下面2/6等表述为历史时点。

**22:54 最新长期资格2/6**：[新隔离SR曲线审计](evidence/rife-vp9-av1-2026-11-15/original-capability-long-audit-1794754481727.json)验证同源码/build有效AI1800.945秒、29.998140FPS、增强54030、PCM100.000241%，输出2560×1440，无音频/GPU/renderer invalid/fallback错误。累计丢帧6、观察期新增4；1767短窗口中1个低于28.5FPS（1340.145–1341.167秒26.418787FPS），零提交窗口0，尾60秒29.994389FPS。完整1770–1800秒块29.978313FPS，末尾0.945秒另保留。已启动非隔离RIFE，另外三组pending，exec session43967仍活跃；原检测相对失败与旧中断矩阵不改判。这里仅确认原档位独立长期个案，整体目标仍未完成。

**22:24 当前验证**：最终修订的[GPU/planar检测对照](evidence/rife-vp9-av1-2026-11-15/common-final-resume-1794750813064/detection-comparison.json)已结束：非隔离通过，隔离因新增1丢帧及1/294低速窗口相对GPU零基线失败，固定门槛保持。绝对短测门槛双环境通过，检测尾滚动p95从5.30/5.34ms降至0.60/0.725ms，不将检测耗时改善扩张为全部稳定性改善。独立[工作组实验审计](evidence/rife-vp9-av1-2026-11-15/workgroup-shape-experiment-analysis-1794752690239.json)绑定同源码/模型及120样本/路径：16×4与4×16未显示一致吞吐收益，均未采用；16×4上游完整模型及奇数/720p三phase全像素比较通过，后者误差均0。实验未宣称SDK性能或长期资格。

基于原六档及绝对短测通过，继续独立目标D的[剩余五组长期队列](evidence/rife-vp9-av1-2026-11-15/common-final-original-capability-1794752635209/status.json)，exec session43967。当前隔离SR正在运行，其余四组pending；两次旧failed判定、新组合及持续倍率四项性能失败不改动。每组保持原模型/尺寸/预算/50ms迟到阈值，真实PCM、无controls/loop/degrade，源码/测试/包README/build冻结，游戏与headless串行守卫继续生效。原检测比较未重跑或放宽，相对改善失败保持为目标A缺口。下面running/stopped段落均为历史时点。

**21:53 最新恢复状态**：当前无游戏或旧任务测试进程，用户Chrome保留，冻结源码/build/模型及长期媒体再次核对一致。新[恢复队列](evidence/rife-vp9-av1-2026-11-15/common-final-resume-1794750813064/status.json)正在串行原六档预检，随后补最终修订GPU/planar各双环境300秒对照，通过原固定门槛后执行隔离SR、RIFE双环境及360p组合双环境各1800秒。当前running不是通过；旧中断矩阵、污染报告和blocked记录均保留。原预算、模型尺寸、音频/迟到阈值不变，当前不修改参与指纹实现或正在服务构建。下面GPU停止/blocked段落保留为历史时点，以本段及新队列终态为准。

21:08连续三轮复核后[阻塞状态](evidence/rife-vp9-av1-2026-11-15/common-final-goal-blocked-2026-11-15.json)生效，当前仍有Overwatch21356、无任务Chrome/Node。最终修订检测路径对照、剩余五组长期和未达标性能目标需要后续GPU验证，不能由静态核查替代。恢复等待用户明确解除GPU停止指示，原报告与先前文档身份快照均保留。

**最新长期状态：GPU已按用户正在游戏的指示停止。** [原driver](evidence/rife-vp9-av1-2026-11-15/common-final-long-driver-1794742705612.json)于20:44:50以1退出、原矩阵failed，不再running。共同源码/build首尾及CPU复算仍一致；[中断审计](evidence/rife-vp9-av1-2026-11-15/common-final-competition-analysis-1794747125283.json)确认干净长期资格仅非隔离SR一组（1800.250秒、30.000278FPS、真实增强54007、PCM99.999389%、全部错误/丢帧0）。这里的干净只指未记录到本次Overwatch重叠，不声称整个系统无其他活动。

隔离SR原平均判定通过（1800.027秒、29.936773FPS、PCM99.996870%），但有游戏重叠与108累计丢帧，需干净复验。[精确曲线](evidence/rife-vp9-av1-2026-11-15/common-final-stall-detail-1794747270053.json)显示1439.899–1441.956秒共2.057秒没有新增呈现提交；这两窗口仍新增57次增强、有效AI计数增长、PCM接近实时。6/1756个约一秒窗口低于28.5FPS，1440–1470秒完整块27.637022FPS，末尾两个30秒块29.997420/29.986419FPS。不能只凭平均FPS和增强进度称呈现稳定。记录全卡遥测与游戏创建时间的重叠，没有逐进程GPU或精确物理帧时间，因果尚未证明。

非隔离RIFE仅保存368.120秒部分观察（新增提交8189、观察平均22.245463FPS、311/361窗口低于57）；原`validation=false/summary=null`保持。停止浏览器后final GPU observer缺失不代表已证实shader自身报错，也不构成1800秒资格。隔离RIFE、360p组合双环境未执行；[剩余五组计划](evidence/rife-vp9-av1-2026-11-15/common-final-remaining-long-plan-2026-11-15.json)仅准备、不运行，须用户明确解除GPU停止指示。任务进程与相关端口[退出检查](evidence/rife-vp9-av1-2026-11-15/common-final-cleanup-1794747252209.json)通过，用户Chrome与游戏保留。整体交付见[部分交付清单](rife-vp9-av1-partial-delivery-2026-11-15.md)，下文旧时点的running描述保留为历史。

**最终共同修订验证**：三阶段源码 `2f5e347c08def6d1cc6fd04532b89280f5860a86ecfedbeab81c30a3753daf70`、demo build `fbaa5189eb9739b5949d26b979d3f9fd28fdc3cb2ea0abe0bbdb312017e12e19` 的独立 [完整短测分析](evidence/rife-vp9-av1-2026-11-15/common-final-short-analysis-1794742674230.json) 已完成。原六档、Sintel六组、odd24四组、22项AI Chrome、完整数值/原尺寸三phase f32参考、场景真值、120样本节点on/off及SDK CPU/query对照均由该修订单独验证。原共同队列电影metadata预检失败继续保留，补跑只替换只读FFmpeg工具，不改播放器或媒体。19:38启动的 [六组各1800秒有效AI长测](evidence/rife-vp9-av1-2026-11-15/common-final-long-driver-1794742705612.json) 尚在running，不能称为长期通过。

本共同修订的300秒非隔离/隔离RIFE平均59.984716/59.982241FPS、丢帧2/1、一秒低于57FPS各1/294、尾60秒滚动检测p95最大0.70/0.90ms，完整30秒尾块最低59.805740FPS；所有事前固定绝对门槛通过。新完整720p组合41.636984/34.474261FPS、持续1.25倍速43.149415/42.777942FPS仍失败；完整模型、实际尺寸、原预算和迟到阈值保持。

该修订节点合成GPU pass sum p50/p95=19.857408/21.102592ms，插桩wall34.715/38.285ms，无插桩33.240/35.285ms；SR端点wall8.565/10.305ms，组合合成wall41.180/44.570ms。合成节点插桩均值开销约4.50%，组合约1.03%，两组含相同额外上传归因fence。SDK CPU插桩提交率变化约+0.0090%/0%，GPU query约−0.0262%/+0.0131%；一次串行对照不证明统计显著、零开销或加速。GPU字段只覆盖RIFE pass，SR为wall/fence；不能相加或倒算实际FPS。下面cf675f1d细节保留为阶段一历史证据，不与共同修订拼接为一次通过。

## 身份与历史证据

阶段一历史短测源码`cf675f1d00d729b9a086898c2a5a5a5320ac4ea47be3be1ecec4bc6c44f40789`，demo build`2ee9b0b96920f8248e8c3d0bfa2f6fba7cd13a6e9a0b6e8ee39a26a3c8bb2136`。
完整Practical-RIFE4.25权重SHA-256`665472509a3c9b50d9436d07e85754b8f1c4bb27ab48a3e531a6ebaec5bac56c`，RT4KSRx2权重`c34a7654fe40f34f6ee0ba47c9c3bea504b18a7c9c045261bfd4733f2662fba0`。
源码、build逐文件清单、工装和模型见[identity.json](evidence/rife-vp9-av1-2026-11-15/presentation-final-short-1794733708924/identity.json)。

真实canvas检查发现旧shader保留字、呈现uniform遗漏及Y倒置；修复前失败与修复后1LSB门禁均保留。旧c917/d09b/79ca的提交FPS报告不能作为有效画面的最终长期资格。旧独立数值/profile仍只证明对应修订的模型输出与计时，不能拼接为当前修订通过。

## 实现和正确性

- RIFE转置卷积改用连续tap权重布局，保持f32张量、完整尺寸、155节点图、累加次序和模型；公共图执行器仍可选`transposedConvolution:'reference'`。
- 稀疏检测增加亮度结构/曝光相关性，支持灰度与低饱和度硬切。已验证I4208 BT709平面走有界CPU复制和32×18采样，其他格式/未知颜色/复制失败仍用GPU检测。模型输入未缩小。
- 硬切保护保留源帧，不增加真实中间帧；后续SR可独立计增强。闪光、运动等负例仍执行完整RIFE，`sceneCutProtection:'off'`保留原模型参考。
- renderer丢失释放保留/在途输出，SR reset传播epoch并释放过期fence结果，恢复尊重暂停和用户阶段开关。
- AudioWorklet有序EOF避免把正常末包耗尽记为underrun；实际PCM耗尽后用同一AudioContext计静音视频尾段，PCM计数不增长。启动裁剪PCM与异步AudioData在途输出均受原预算约束，不抬高buffer容量或150ms启动阈值。

本修订866单元/121文件、类型检查、Chrome22/22、质量35、release28、19包边界和7资产审计通过。串行短测的算子、完整SR、完整RIFE默认与f32 reference、原输入尺寸三phase全帧/中间张量等价、完整模型校准、renderer6项像素及场景门禁通过。尚未以这些短测代替长期性能。

## 当前性能归因

节点工装拒绝覆盖文件，实际检测timestamp-query，48张不同真实720p运动源帧，首次/预热单列，每路径120个稳态输出。1倍速完整RIFE相位比例1/2，1.25倍速7/8；端点借用不运行RIFE，组合每输出时隙运行SR。

[当前插桩profile](evidence/rife-vp9-av1-2026-11-15/presentation-final-short-1794733708924/nodes-instrumented.json)中，完整RIFE合成GPU pass sum p50/p95为19.268/20.644ms；wall为33.135/35.520ms。SR端点wall8.105/10.015ms；组合合成wall39.915/42.830ms。当前热点block4.lastconv均值1.686ms，block3.lastconv0.831ms，block4.down0约0.822ms。早期本轮profile最大转置卷积均值3.333/1.666ms；准确对照须参考完整身份和[同条件候选证据](rife-vp9-av1-tasks-2026-11-15.md)，不将不同修订整机差异单独归因于该算子。

GPU字段只覆盖RIFE计算pass；SR为完整stage wall/fence。额外上传fence与query读回改变节点路径，CPU调用、map等待与GPU执行存在包含关系，不能相加。未测显存带宽/缓存命中，且timestamp约65.536μs量化，不能伪称细粒度硬件精度。[无节点插桩](evidence/rife-vp9-av1-2026-11-15/presentation-final-short-1794733708924/nodes-uninstrumented.json)及SDK CPU/query on/off已有独立真实播放报告，最终汇总待全部短测结束。推理耗时倒数不是实际播放FPS。

原三档双环境40秒约30/60/60FPS通过。720p完整RIFE+SR输出1440p60双环境仅44.02/34.40FPS，低于原57FPS门槛；持续1.25倍速为43.96/45.21FPS，两个60秒测试的全部一秒窗口均低于57。失败报告保留，不启动这些档位的长期通过测试。

[短测完整汇总](evidence/rife-vp9-av1-2026-11-15/presentation-short-analysis-1794735571870.json)核对同一source/build的28份真实播放报告，24通过/4性能失败。RIFE双环境300秒为60.002196/60.005855FPS、丢帧0、低于57窗口均0/295，尾60秒滚动检测p95最大0.600000/0.820000ms，尾FPS60.007789/59.989514，完整30秒尾段均≥59.96；所有事前固定绝对限值通过。原旧renderer基线不能提供完整优化因果，补当前有效renderer的GPU采样参考双环境300秒比较，保持原门槛。

Sintel六组完整SR约24FPS、RIFE/组合auto48约48FPS，奇数641×359/24FPS的RIFE/组合四组约60FPS通过。所有SDK CPU/query插桩对照约60FPS；一次串行对照只报告观测变化，不宣称统计显著或零开销。查询计时只覆盖最近有界GPU样本，启动CPU累计另列。所有通过组异步GPU验证、renderer fallback/invalid及音频underrun/overflow为零。

## 画质证据及取舍

SDK CPU方法插桩相对无插桩的提交FPS变化为非隔离−0.0476%、隔离−0.0115%，GPU query观察为−0.0115%/−0.0214%；四组都约60FPS，PCM保持实时。节点插桩的完整RIFE合成均值33.252ms对无插桩32.805ms（+1.36%），组合39.898ms对39.182ms（+1.83%）；两者仍含同样额外上传归因fence。SR端点8.246/8.284ms的一次负变化不说明插桩加速，原RIFE借用端点接近计时分辨率，其相对百分比不作有意义开销结论。样本与完整分段见上述短测汇总。

[独立解析真值门禁](evidence/rife-vp9-av1-2026-11-15/presentation-final-short-1794733708924/scene-structure/report.json)覆盖12种内容、65×67/641×359/1280×720，使用明确t=.5中间图、切换时刻和运动/边缘mask。PSNR按编码RGB8计算，SSIM为非重叠8×8 BT709亮度窗口，无天然视频伪造真值。

720p观测如下，门禁要求硬切源帧所有权/计数正确，负例输出与保护off完整模型完全相同；没有用低客观分数宣布模型伪影已经解决。

| 合成内容 | 原RIFE PSNR dB / SSIM | 保护行为 |
|---|---:|---|
| 灰度硬切 | 17.67 / 0.8506 | 保留A与真值逐像素相同，真实中间帧0 |
| 低饱和度硬切 | 17.64 / 0.8512 | 保留A与真值逐像素相同，真实中间帧0 |
| 全屏闪光 | 20.72 / 0.9395 | 完整RIFE，与off相同 |
| 裁剪饱和闪光 | 17.26 / 0.8873 | 完整RIFE，与off相同 |
| 曝光渐变 | 31.54 / 0.9904 | 完整RIFE，与off相同 |
| 快速平移 | 17.99 / 0.8933 | 完整RIFE，与off相同 |
| 灰度平移 | 15.89 / 0.8799 | 完整RIFE，与off相同 |
| 镜头运动模糊 | 18.90 / 0.9112 | 完整RIFE，与off相同 |
| 遮挡显露 | 29.60 / 0.9965 | 完整RIFE，与off相同 |
| 物体交叉 | 17.93 / 0.9511 | 完整RIFE，与off相同 |
| 局部运动 | 20.10 / 0.9853 | 完整RIFE，与off相同 |
| 字幕细线 | 20.11 / 0.9854 | 完整RIFE，与off相同 |

连续硬切和reset/首对缓存由单元及GPU epoch门禁验证。完全平坦灰场切换、某些超出位移搜索的运动仍存在歧义，不靠降低阈值把所有运动保护掉。

[原始Sintel自然观察](evidence/rife-vp9-av1-2026-11-15/natural-observation-1794733769195/report.json)保留原生、完整SDK保护on/off的10.5/25.5/41.17秒图。25.5秒屋顶明亮场景和片名/片头已核对，PTS略有不同，仅为可复现画面观察，不赋PSNR/SSIM。原黑画面失败仍在旧目录保留。

## 尚待交付

同修订GPU检测参考双环境300秒结束，当前[采样后端对照](evidence/rife-vp9-av1-2026-11-15/presentation-detection-comparison-1794736254801.json)通过原绝对门槛及检测p95减少25%/丢帧和低速窗口减少50%的路径比较：GPU尾段检测p95最大5.90/4.96ms，平面0.60/0.82ms；低速窗口3/295、2/294→0/295、0/295；采样初值后renderer丢帧1/2→0/0。两组参考平均59.939/59.915FPS，优化60.002/60.006，全部音频0/0。仅是同当前代码的采样后端比较，一组串行运行不能声明统计显著性。

阶段一技术实现和适用验证完成，推进VP9→AV1接入；原三档长期资格未宣称通过。后续Core更改会改变指纹，正式六组1800秒在共同最终修订统一冻结后执行。cf675f1d短测证据原样保留，不与后续修订拼接为一次最终通过。

最终短测、固定稳定性限值、实际资源/PCM/一秒窗口分析和符合短测档位的六组各1800秒有效AI长跑；相同最终源码、模型、build身份，保留全部失败。所有操作/停顿/短窗口必须独立报告；缓冲不作为可排除控制操作。

静音headless提交和内部AudioContext/PCM不测物理屏幕/扬声器。全卡GPU遥测不等于本进程独占显存，JS Heap与GPU分配分开。`uniqueTimestamps`是相邻时间戳变化次数，不是全局唯一集合。其他GPU、Firefox、物理Safari、移动端、HDR/DRM、外部发布审查和Docker实测保留独立状态。
