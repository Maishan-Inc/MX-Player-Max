# 三阶段部分交付与GPU停止状态

2026-11-22 本修订最新交付已生成：[source6d0e/3f4d报告](evidence/rife-vp9-av1-2026-11-15/source-feature-final-2026-11-22-1795279954773/delivery-final.md)记录十例各1800秒9/10、原六档/A通过、B非隔离音频欠载失败及C持续低速。任务进程/端口已退出，用户Chrome保留；整体active，独立绑定复用候选未采用、WASM restricted。本文下方仅为11-15历史停止快照，不能视为当前仍在游戏或仍有未结束长测。

本文保留11-15 21:08停止时的历史交付快照。用户随后明确恢复GPU工作；最新同修订原能力长期4/6、组合音频失败、独立模型/时间轴探测及退出状态见[11-16恢复证据](rife-vp9-av1-resume-evidence-2026-11-16.md)。旧报告和清单不覆盖，整体目标仍未完成。

2026-11-15，Windows Chrome157.0.8103.51 / RTX5070。用户确认“正在游戏，保持停止 GPU 测试”，任务GPU测试保持停止。CPU审计与文档整理已完成；整体目标未完成，未给予二进制发布批准。原报告、失败、媒体和未提交修改均保留，没有提交或重置。

| 阶段 | 技术与实测 | 性能资格 | 可发布 |
|---|---|---|---|
| RIFE第二轮 | 完整f32模型/参考、连续tap权重、场景检测、生命周期与renderer真实像素修复通过共同短测 | 原档短测通过；当前干净1800秒仅非隔离SR一组；完整720p组合与持续1.25倍速失败 | 整体条件未满足 |
| VP9正式SDK候选 | Native/WebCodecs优先、专用WASM后备、原子回退与真实媒体专项22/22 | 对应320×180/30FPS双环境40秒通过；未外推720p或30分钟吞吐 | WASM restricted |
| dav1d AV1插件 | Main8-bit420、真实single/SIMD、MXWF/Worker/容器/候选及专项24/24 | 对应320×180/30FPS双环境40秒通过；未扩张色彩/film grain/10-bit范围 | WASM restricted |

共同冻结源码SHA-256为`2f5e347c08def6d1cc6fd04532b89280f5860a86ecfedbeab81c30a3753daf70`，demo构建为`fbaa5189eb9739b5949d26b979d3f9fd28fdc3cb2ea0abe0bbdb312017e12e19`。本次CPU审计复算一致。RIFE4.25权重`665472509a3c9b50d9436d07e85754b8f1c4bb27ab48a3e531a6ebaec5bac56c`、RT4KSRx2权重`c34a7654fe40f34f6ee0ba47c9c3bea504b18a7c9c045261bfd4733f2662fba0`保持。源码逐文件、WASM、模型、媒体、构建、工装、报告及文档的身份见[部分交付清单](evidence/rife-vp9-av1-2026-11-15/common-final-partial-delivery-inventory-2026-11-15.json)。清单仅绑定此时点，不代表全部完成或批准发布。

共同修订已完成类型/构建、933单元/132文件、35质量、28release合同、21包边界与WASM审计；当前Chrome AI22/22、VP922/22、AV124/24，以及renderer像素、算子、完整双模型、f32参考、原尺寸三phase、校准及场景真值门禁通过。这些是已保存的共同修订验证，本次停止GPU后仅做已保存数据的CPU分析。

[最终短测汇总](evidence/rife-vp9-av1-2026-11-15/common-final-short-analysis-1794742674230.json)含28份播放报告，24通过、4性能失败。非隔离/隔离720p RIFE300秒为59.984716/59.982241FPS，累计丢帧2/1，低于57FPS窗口各1/294，尾60秒滚动检测p95最大0.70/0.90ms；事前固定限值通过。720p完整组合输出1440p60仅41.636984/34.474261FPS；持续1.25倍速RIFE为43.149415/42.777942FPS，均低于57FPS。原模型、输入尺寸、0.6预算、50ms迟到阈值及错误阈值未降低，不对失败档启动预期必败的长期通过尝试。最终节点GPU/pass与CPU/wall存在包含关系，不相加或倒算播放FPS。

| 原六组1800秒矩阵 | 原始判定 | 最新长期资格 |
|---|---|---|
| 非隔离720p SR x2→1440p30 | 通过：1800.250秒，30.000278FPS，增强54007，PCM99.999389%，丢帧/错误0 | 可保留；观测区间未与本次游戏重叠 |
| 隔离720p SR x2→1440p30 | 平均门槛通过：1800.027秒，29.936773FPS，PCM99.996870%，累计丢帧108 | 与游戏重叠、有呈现停顿；需干净复验 |
| 非隔离720p RIFE→720p60 | 原报告failed，summary/final缺失；只观察368.120秒 | 停测试造成中断，未完成1800秒 |
| 隔离720p RIFE→720p60 | 未执行 | 待验证 |
| 非隔离360p RIFE＋SR→720p60 | 未执行 | 待验证 |
| 隔离360p RIFE＋SR→720p60 | 未执行 | 待验证 |

[中断感知审计](evidence/rife-vp9-av1-2026-11-15/common-final-competition-analysis-1794747125283.json)明确`allSixPassed=false`、`cleanLongQualificationCount=1`。这里“干净”只指未记录到本次Overwatch重叠，不证明全部用户与系统活动不存在。[停止证据](evidence/rife-vp9-av1-2026-11-15/gpu-competition-stop-2026-11-15.json)记录游戏21356于20:24:55.764启动；核实Chrome根42140的Node父进程10256运行本任务后，仅停止该测试浏览器。原driver于20:44:50.997退出1、状态failed，源码/build首尾一致。首次根进程守卫因GPU子进程也携带`--headless`而拒绝动作，排除`--type=`子进程后才执行；用户Chrome31460与游戏保留。

[隔离SR完整停顿分析](evidence/rife-vp9-av1-2026-11-15/common-final-stall-detail-1794747270053.json)显示1439.899–1441.956秒连续2.057秒没有新增画面提交。这两窗口仍新增57次增强，PCM接近实时、有效AI计数增长，不能以有效AI时长或平均FPS掩盖呈现停顿。1756个约一秒窗口中6个低于28.5，1440–1470秒完整块27.637022FPS；最后两个完整30秒块29.997420/29.986419FPS。initial已丢1帧，观察期新增107帧。非隔离SR无零提交或低于28.5窗口，尾块29.997229/30.008081FPS。

全卡5秒遥测与游戏创建时间分段保留。隔离SR创建前197样本的GPU利用率p95为27%，之后162样本p95为99%；这包含系统全部进程，未测逐进程归属，也不能证明停顿完全由游戏造成。第一GPU观测完成于页面/模型启动前，与播放相对时间相加只能形成UTC下界，不能伪称精确UTC停顿时间。SDK对象GPU分配在两组SR均固定94,319,812bytes；它与全卡显存MiB不是同一个指标。停顿期仍计wall FPS，没有人为排除。

RIFE中断曲线最后累计presented8200，减initial11为8189，观察平均22.245463FPS，311/361个窗口低于57，累计丢帧648（initial24，观察新增624）。这些仅是部分观察。browser closed和GPU observer缺失是停止浏览器后的报错，不据此宣称内在shader故障；也不把短暂恢复至60FPS当作长期通过。完整报告中的summary采用单独final快照；CPU曲线分析采用最后curve观察，因此完整SR平均值存在约一帧的边界差异，原判定和计数均未改写。

[退出快照](evidence/rife-vp9-av1-2026-11-15/common-final-cleanup-1794747252209.json)检查任务Chrome/Node、原停止PID和TCP4189、4190、4173、5173、5174、5175：任务进程和相关监听均无残留，用户Chrome31460与Overwatch21356仍存在。检查仅只读，没有进一步关闭进程。CPU分析工装首次因空的“游戏创建后”采样分组失败，[原失败](evidence/rife-vp9-av1-2026-11-15/common-final-stall-detail-attempt1-failed.json)保留；改为0样本/null统计后成功，无虚构零负载数据。

[剩余五组准备记录](evidence/rife-vp9-av1-2026-11-15/common-final-remaining-long-plan-2026-11-15.json)未启动。用户明确解除GPU停止指示后，仍需确认同冻结身份、串行运行和新短测条件，使用新目录补隔离SR、RIFE双环境和360p组合双环境；不能覆盖原中断矩阵、拼接不同修订或借游戏进程消失自动恢复。失败的新组合/倍速目标需要继续优化与独立验证。

生产WASM审查门禁保持；内部工装的restricted测试不代表批准发布。VP9 threaded及AV1 threaded缺host glue，运行资格受限；法律/专利审查、独立机器可复现构建、AV1未验证位深/film grain/HDR及跨浏览器/物理音画仍分别保留缺口。[总release readiness原失败日志](evidence/rife-vp9-av1-2026-11-15/common-final-release-readiness.log)还缺Chrome latest-1、通用Native/WebCodecs长期矩阵和Docker实际构建/运行证据，没有伪补。

公开API和运行示例见[AI](../api/ai-postprocess.md)、[WASM解码注册](../api/wasm-decoders.md)、[VP9验收](vp9-sdk-acceptance-2026-11-15.md)、[AV1验收](av1-dav1d-acceptance-2026-11-15.md)、[RIFE验收](rife-round2-acceptance-2026-11-15.md)与[共同任务](rife-vp9-av1-tasks-2026-11-15.md)。包README、CHANGELOG与demo示例已在此前共同修订实现；本次只更新独立交付/验收文档和项目内CPU工装，冻结身份保持。
