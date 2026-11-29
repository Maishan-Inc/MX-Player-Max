# Windows Chrome 验收记录（2026-11-14）

2026-11-28 工装更新：`createWindowsChromePaths` 支持可选 `MXP_CHROME_EXECUTABLE`，将项目内已有 `.exe` 的绝对路径传给 Playwright 与子进程。缺失文件、目录、其他扩展名、越界路径、外部 junction 和重复大小写别名均被拒绝。未配置时继续使用测试入口选择的已安装浏览器 channel。

当前安装的 Chrome 从 158.0.8127.36 更新到 .37，触发了旧长期队列的浏览器冻结失败。旧报告和五个 .36 合格个案保留在[独立审计](evidence/rife-vp9-av1-2026-11-15/mp4-range-browser-change-audit-2026-11-28-v4.json)。本次将 .37 launcher 与完整版本运行目录逐文件复制到项目内，264 个文件、528059819 bytes；[快照身份](../../.release-tmp/tools/chrome-158.0.8127.37/identity.json)和[实际启动核对](evidence/rife-vp9-av1-2026-11-15/chrome37-launch-smoke-2026-11-28-v4.json)验证版本、路径、BelowNormal、headless、静音、退出和完整目录未变。安装目录、注册表和更新服务没有修改。

冻结测试入口示例（执行前仍需保证 GPU 串行）：

```powershell
$env:MXP_CHROME_EXECUTABLE = 'F:\Kaifa\MX-Player-Max\.release-tmp\tools\chrome-158.0.8127.37\chrome.exe'
& 'F:\Kaifa\MX-Player-Max\scripts\quality\windows-chrome.ps1' -TaskCommand @('pnpm', 'test:chrome')
```

Chrome 运行文件只能作为本地验收快照；测试身份须同时绑定完整版本目录、辅助函数、实际浏览器版本与输出。下文是 2026-11-14 对应修订的历史验收，不向新工装或 .37 继承长期资格。

状态：本机当前 Chrome 的后台自动化已完成。四组 Native/Custom × 隔离/非隔离均完整播放 30 分钟，所有已测指标达标；742 项单测、构建/类型检查、Chrome 50 项和四格 smoke 通过。物理首音与音画漂移仍缺测，完整性能发布门禁未通过。

## 范围与环境

- 仅验证本机已安装的 Google Chrome `157.0.8103.51`；Firefox、物理 macOS Safari 暂不执行，上一 Chrome 稳定大版本未执行。
- Windows 11 专业版 `10.0.26100 x64`，NVIDIA GeForce RTX 5070，驱动 `32.0.16.1714`。
- WebGPU 实际 adapter 为 `nvidia/blackwell`，非 fallback，支持 `shader-f16`、`float32-filterable`。
- 长跑 Native 使用 HTMLVideo；Custom 使用 WebCodecs VP8/Opus、Canvas2D 和 AudioWorklet，隔离组为 SAB，非隔离组为 MessagePort。WebGPU/AI 数值门禁另行记录，不将本次长跑当作 AI 全链路长跑。
- 浏览器程序只读使用 `C:\Program Files\Google\Chrome\Application\chrome.exe`。所有测试生成数据、构建、缓存、profile、下载、临时文件和报告均限定在 `F:\Kaifa\MX-Player-Max`。
- 用户要求不影响游戏窗口，后续测试使用已安装 Chrome 的无界面模式，PowerShell 入口降低进程优先级为 BelowNormal。报告保留 `headless: true` 与 `loadContext: user-gaming`；并行活动会影响计时，这些数据不能作为空闲机器性能保证。
- 最终 Custom 长跑约每分钟检查项目 Chrome 的窗口句柄与优先级；Chrome 自行提权的子进程被降回 BelowNormal。原始检查保留在 Custom 输出目录的 `priority-audit.jsonl`，检查时未出现可见窗口；不将低优先级解释为零资源竞争。

## 已完成的验证

| 验证 | 结果与证据 |
|---|---|
| 构建及完整类型检查 | 通过；新增 Chrome 配置在后台模式调整后另行类型检查通过 |
| Workspace 单测 | 742/742；以 `evidence/current-test-counts.json` 为准；含 7 项大文件解封装和 9 项 Custom 欠载/快照/输出恢复/压缩包预算回归 |
| 质量脚本与验收计数 | 25/25，`quality:acceptance-drift` 通过 |
| 发布脚本、包结构 | 28/28 发布脚本测试、19 个可发布包结构验证通过；不等同于发布许可 |
| 已安装 Chrome 可见模式 | Native 缓冲修复后的 44 项 UI、媒体、VP8 WASM 功能回归通过；发生在大文件解封装修复前，不作为后者的可见实机证明 |
| 已安装 Chrome 后台模式 | 修复后 50/50 严格通过：44 项 UI/媒体/VP8 WASM、2 项 VP9 Worker、4 项性能 smoke 用例 |
| 截图 | 可见与后台各三张独立基线，逐张检查后严格比较；响应式视口是 Windows Chrome 模拟，不是移动设备 |
| WebGPU 数值 | 当前 Chrome + RTX 5070 的 27 kernel、7 数值检查、RT4KSR、RIFE 门禁均通过；这些测试在用户提出后台要求前完成 |

修复后可见模式功能报告：`.release-tmp/chrome-windows/runs/2026-11-14T06-04-03.440Z/`。
Custom 欠载修复前后台 50 项报告：`.release-tmp/chrome-windows/runs/2026-11-14T07-01-35.330Z/`。
滞回/恢复中间修复后台 50 项报告：`.release-tmp/chrome-windows/runs/2026-11-14T08-16-40.629Z/`。
完整调度修复后最终 50 项报告：`.release-tmp/chrome-windows/runs/2026-11-14T08-26-01.852Z/`。
WebGPU 日志：`.release-tmp/chrome-windows/reports/webgpu-*.log`。

## 本次修复

第一组可见 Native 非隔离尝试发现：媒体继续播放，但 SDK 将正常 `progress/stalled` 误报为缓冲，活跃计时停在约 30.5 秒。该次运行已中断，诊断保留于
`.release-tmp/chrome-windows/long-run-2026-11-14/interrupted-native-diagnostic.json`，不作为完整长跑证据。

Native 管线现按 HTMLVideo 是否缺少后续数据判断播放缓冲，排除暂停、结束、seek；数据恢复后清除旧缓冲标志。新增两项单元回归先观察到失败、修复后通过，Chrome Native smoke 持续注入正常 `progress/stalled` 验证不会冻结计时。公共 API 文档、Core README 与变更记录已同步。

重新采集时，第一组 Native 非隔离完整播放 30 分钟，累计掉帧 10、首帧 5381.8 ms、首字幕 5845.5 ms。
首帧开销集中在 5315.5 ms 的探测阶段，后端就绪后到首帧仅 50.6 ms。检查和本地复现发现：
探测在 64 MiB 扫描预算后停止建立 Cluster 列表，98,824,363-byte 长文件的 Custom 解封装会在
1230.252 秒错误 EOF，且尾部 Cues 丢失；探测发起 1258 次请求但实际只读取 4070 bytes。

现通过校验 SeekHead 定位尾部 Cues，大文件探测保留前两个 Cluster、顺序播放按需继续发现后续
Cluster；已知边界内合并最多 12 字节 EBML Header 读取，不扩大 Range/元数据/无索引 seek 预算。
相同样本复现结果：探测 20 次请求，hasSeekIndex=true，输出 602 个 Cluster/144416 个压缩包，
覆盖至 1809.996 秒。新增 7 项回归覆盖完整尾部、前后索引 seek、无索引预算、错误 SeekHead、
未知 Cluster 和损坏尾部错误。原完整 Native 失败报告、第二组中断进度及旧复现结果分别保留在
`evidence/windows-chrome-2026-11-14/pre-tail-fix/`，不与修复后四组矩阵混用。

## 独立后台性能 smoke

最终四组均完成并通过严格 smoke 校验。修复前 Native 非隔离的 CPU 实测 `2079.362 ms` 超过
`2000 ms` 阈值，该原始失败记录另存于 `pre-tail-fix/smoke/`；不放宽阈值、不删除失败记录。

| 路径/环境 | 首帧 ms | Seek ms | Chrome 进程 CPU ms | 掉帧 | 校验 |
|---|---:|---:|---:|---:|---|
| Native 非隔离 | 185.60 | 8.30 | 1274.314 | 0 | 通过 |
| Native 隔离 | 133.91 | 8.47 | 599.088 | 0 | 通过 |
| Custom 非隔离 | 222.70 | 18.30 | 671.162 | 0 | 通过 |
| Custom 隔离 | 277.76 | 31.25 | 703.698 | 0 | 通过 |

完整 JSON 与比较摘要见 [`evidence/windows-chrome-2026-11-14/smoke/summary.json`](evidence/windows-chrome-2026-11-14/smoke/summary.json)。首音与物理音画漂移均保留 `null + reason`；短跑 schema 允许它们缺失，不代表这两项已验收。

上表为完整调度修复后的最新记录，原始目录为 `.release-tmp/chrome-windows/smoke-custom-scheduled-2026-11-14/`。
之前通过的四格 smoke 原始报告继续保留于 `performance-smoke-final-2026-11-14/` 及
`smoke-custom-repaired-2026-11-14/`，不改写中间尝试的源码指纹或指标。

## 四组 30 分钟长跑

四组全部完成，所有已测指标达标，原阈值未调整。最终 Custom 隔离组使用 SAB，音频欠载为 0，
非隔离组使用 MessagePort，记录到一次欠载并自动恢复。测试结束后项目 Chrome 进程为 0，
预览服务器端口 4177 已释放。完整原始记录与逐项比较汇总见
[`evidence/windows-chrome-2026-11-14/long-run/summary.json`](evidence/windows-chrome-2026-11-14/long-run/summary.json)。

Native 非隔离与隔离已各完成 30 分钟，均零掉帧，所有已测指标达标。Custom 非隔离停在约
66 秒，SDK state=playing、buffering=true，活跃时长约 50.67 秒。该尝试已停止并保存
`long-run-final-2026-11-14/interrupted-custom-progress.json`，不作为完成证据。

回归先确认视频低水位滞回阻断后续音频包、消费恢复未发布 `playing` 两处缺陷，再修复：音频
需要补充时绕过视频滞回但保留硬容量；当前 epoch 的 PCM 实际消费恢复后清除缓冲。SAB 共享
计数先发布、再发送一次恢复通知，getter 不触发回调；暂停/旧 epoch 消息和单纯 PCM 入队不
触发恢复。

第一次 Custom 修复长跑仍在约 117 秒停住：音频已空、视频硬容量 8 帧达到上限。诊断及源码指纹
保留为 `interrupted-custom-hard-capacity-progress.json` 和对应 metadata。补充调度修复后，视频
等待容量时先处理下一音频包；保持各轨道内部顺序，最多额外读取一个响应，持有压缩包合计不
超过 32 MiB/65536 个。满队列、无音频向前读取上限和字节预算均有回归。Core 152 项、Audio
39 项及完整 742 项 Workspace 单测通过，构建/类型检查通过。

保留已完成 Native 原始报告，仅重跑两组 Custom，分目录及真实源码指纹记录。
首次 Custom 修复报告与进度目录：`.release-tmp/chrome-windows/long-run-custom-repaired-2026-11-14/`。
该中间修复的四格 smoke 与中断 Custom 尝试使用源码指纹：
`98bc68656f161b66dc5ac3f8c200be9b64a2fb79eeb4952a3f995a51a98523dc`。

完整调度修复后的最终四格 smoke 与 Custom 长跑使用源码指纹：
`68a5cbd0c94485927828243d9d725c6cb7b51dc6a05969b4216004eb9e7d02d0`。
新 Custom 长跑目录：`.release-tmp/chrome-windows/long-run-custom-scheduled-2026-11-14/`。

Custom 非隔离约 23 分钟检查点已越过旧 1230.252 秒提前 EOF 边界，音频欠载计数为 1、
outputState=running、buffering=false，确认一次真实后台消费恢复。该管线诊断保留为
`evidence/windows-chrome-2026-11-14/custom-non-isolated-recovery-checkpoint.json`，不替代物理音画测量。

Custom 非隔离完整运行 `1800116 ms`：首帧 `267.70 ms`、首字幕 `648.40 ms`、Seek `24.90 ms`，
丢帧 `166`，丢帧率 `0.0030816069`，CPU `223501.144 ms`，最终 JS Heap `10402479 bytes`、
增长 `4203606 bytes`。视频队列峰值 8、PCM bufferedFrames 峰值 23040，一次音频欠载已恢复。
所有已测指标均在原阈值内；`firstAudioMs` 与物理 `avDriftMicros` 缺测使严格 validation=false。

样本 `tests/media/generated/long-run-vp8-opus-30m.webm`：1810 秒、98,824,363 bytes，SHA-256
`678bfd1f3b7533d50af5af994f9b4c3661adc5d268e81e235605c95d91faf2cc`。

原始报告与每 30 秒进度：`.release-tmp/chrome-windows/long-run-final-2026-11-14/`。

大文件解封装修复后、Custom 欠载修复前源码指纹（原四格 smoke 与两组 Native 长跑）：
`36eaad52fe2d32c7d957a73285d6da961ef3a235299d90e59f68b6364b29dba0`。

| 指标 | Native 非隔离 | Native 隔离 | Custom 非隔离 | Custom 隔离 |
|---|---:|---:|---:|---:|
| 活跃时长 ms | 1800177.5 | 1800113.835 | 1800116 | 1800082.46 |
| 首帧 ms | 200.20 | 182.61 | 267.70 | 325.255 |
| 首字幕 ms | 664.70 | 625.805 | 648.40 | 721.275 |
| Seek ms | 11.90 | 18.345 | 24.90 | 23.85 |
| 掉帧 | 0 | 0 | 166 | 80 |
| Chrome 进程 CPU ms | 217883.370 | 241201.613 | 223501.144 | 235969.757 |
| 最后 JS Heap MiB | 5.180 | 5.039 | 9.921 | 22.271 |
| JS Heap 增长 MiB | -0.626 | -0.422 | 4.009 | 16.693 |
| 采样 JS Heap 峰值 MiB | 6.990 | 6.637 | 40.325 | 26.099 |

Native 保留解封装修复后的原始长跑，Custom 使用后续音频调度修复版本，两个真实源码指纹
分别保存；汇总明确标记 `mixedSourceRevisions: true`，不作为同一源码版本的完整发布矩阵。
最终代码指纹复核仍为 `68a5cbd0c94485927828243d9d725c6cb7b51dc6a05969b4216004eb9e7d02d0`。

四组的 `firstAudioMs` 和物理 `avDriftMicros` 均为 `null + reason`，严格校验 false；
`firstAudioMs exceeds 2500` 是缺测触发的 schema 文案，不能解释成实测超过 2500 ms。

## 文件占用与收尾

所有目录均位于项目内。当前逻辑文件大小（含此前保留的 Chrome 尝试与既有构建产物，不是新增
磁盘分配差值）为：Chrome 测试/缓存/profile/临时目录 `104.093 MiB`，长跑样本 `94.246 MiB`，
Demo 构建 `1.708 MiB`，19 包构建合计 `4.928 MiB`，以上合计 `204.975 MiB`。
依赖和其他发布临时目录不在此统计范围。逐目录记录见
[`evidence/windows-chrome-2026-11-14/artifact-footprint.json`](evidence/windows-chrome-2026-11-14/artifact-footprint.json)。

最终 Custom 长跑共保存 56 次窗口/优先级检查，检查时可见窗口均为 0；隔离组开始后 3 个自行
提权的 Chrome 子进程降回 BelowNormal。结束时 Chrome 进程与预览监听均为 0。原始检查见
`evidence/windows-chrome-2026-11-14/priority-audit.jsonl`。未提交、未发布，保留原始失败与中断证据。

## 证据边界

Chrome CPU 为 CDP 浏览器进程累计 CPU 计数的采样结果，不保证捕获两次采样之间的短生命周期进程；内存为 `performance.memory.usedJSHeapSize`，不是全系统或 GPU 内存；掉帧率是功耗代理，不是物理功耗。

首 PCM 消费与视频提交偏差是管线诊断，不能代替物理首音与物理音画漂移。四组跑满、已测指标达标、完整发布门禁通过分别记录。严格长跑门禁仍要求缺失的独立音视频输出测量，不放宽阈值或填入推断值。
