# 第二轮 AI 归因工装

节点工装为 `scripts/quality/profile-ai-nodes.mjs`，真实输入由 `generate-ai-profile-frames.mjs` 从已有720p30运动媒体精确解码48张PNG，不做resize。生成器拒绝已有目录，profile在启动Chrome前独占创建输出文件；失败也保存报告，不能重用输出名。

```powershell
$env:MXP_WEBGPU_CHANNEL = 'chrome'
& 'F:\Kaifa\MX-Player-Max\scripts\quality\windows-chrome.ps1' -TaskCommand @('node', 'scripts/quality/generate-ai-profile-frames.mjs')
& 'F:\Kaifa\MX-Player-Max\scripts\quality\windows-chrome.ps1' -TaskCommand @('node', 'scripts/quality/profile-ai-nodes.mjs', '--samples=120', '--rate=1.25', '--isolated=true', '--output=docs/development/evidence/rife-vp9-av1-2026-11-15/my-new-profile.json')
```

每次GPU测试前核对无其他任务GPU测试进程。`--instrumented=false`用同一输入/路径测未插桩推理，仍需另测实际SDK播放的插桩开销。不能用推理耗时倒数宣称实际FPS。

工装分别记录模型下载/解析、图初始化、每路径第一次执行、三个预热、每路径至少100次稳态输出和原始采样。同步pipeline创建及第一次dispatch/fence可能包含驱动编译，无法独立拆出纯shader编译时间，故不把其伪装成独立GPU编译计时。组合路径的“第一次”在RIFE和SR单项之后，已经使用热图。

每个稳态请求用真正不同的相邻源帧，并覆盖phase；1倍速30→60节奏完整合成占1/2，1.25倍速占7/8（.125、.25、.375、.5、.625、.75、.875），组合每个输出时隙执行完整SR。端点借用源帧不运行RIFE。profile为了完整模型归因，即使检测到硬切也执行完整RIFE，并记录检测结果；保护参考和实际SDK路径另测。

GPU `timestamp-query`先查adapter feature，再实际请求device；失败记录原因，GPU计时字段为null，保留wall/fence结果。每pass GPU时间与整图首尾span独立报告，CPU记录、bind group创建、参数写入、提交、fence和query map等待也独立报告。bind group时间是CPU记录时间的子项；GPU执行包含在fence等待中，不能把这些字段相加。检测map等待包含GPU计算/复制、驱动和CPU唤醒，不是纯GPU耗时。

输入上传call和额外upload fence用于归因；该额外fence以及节点query/readback改变串行路径的开销，未插桩播放没有这个额外上传fence。SR时间为其完整stage wall/fence，当前没有SR逐层timestamp，不能把组合报告的RIFE GPU字段解释成整个组合的GPU时间。权重/激活分类是实际分配和逻辑图形状，未测缓存命中、DRAM带宽或硬件访问次数。

首个成功报告：[baseline-nodes-isolated-rate125-attempt2.json](evidence/rife-vp9-av1-2026-11-15/baseline-nodes-isolated-rate125-attempt2.json)。绑定源码 `36b21360…` 和原模型hash，Chrome157/RTX5070，实测timestamp可用。此修订只含新工装、可选计时callback、静音/隔离服务和测试；模型数学/默认精度/播放算子未优化。单RIFE合成：GPU pass sum p50/p95=23.134/24.445ms，wall=35.635/39.170ms（含额外上传fence和query读回）。最大节点block4.lastconv均值3.333ms、block3.lastconv1.666ms；CPU bind group均值0.322ms。SR端点wall p50/p95=7.755/9.575ms，RIFE+SR合成wall42.950/46.365ms。timestamp观察到约65.536µs量化步长，极短节点可能为0，不能给出不存在的精细测量精度。

第一次尝试错误地使用page CDP target调用browser-only `SystemInfo.getInfo`，已改为browser target，失败报告和日志保留，未覆盖旧文件。当前归因仍待无插桩对照、真实SDK双环境基线及实际播放插桩开销；本报告不是性能达标或新长期能力通过记录。
