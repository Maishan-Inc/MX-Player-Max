# AI 后处理：插帧与超分辨率

本目录记录 MX-Player-Max 的 AI 增强特性设计与实现指南。

## 关键前提

**AI 后处理不属于任何解码后端分支。** 它位于解码之后、渲染之前，与 WebCodecs、WASM、HTMLVideo 解码器完全正交。

```text
                   解码器（生产帧）
                         ↓
            WebCodecs / WASM / HTMLVideo
                         ↓
                    VideoFrame
                         ↓
              AI 后处理（变换帧）← 你在这里
                         ↓
            插帧 → 超分 → 滤镜
                         ↓
                    渲染器
```

**技术事实**：
- WebCodecs → VideoFrame 是 AI 的**首选目标**——硬件解码把 CPU/GPU 预算留给神经网络。
- WASM → VideoFrame 技术可行但性能最差——软解已吃满 CPU，叠加 AI 是最糟组合。
- HTMLVideo 原生路径首阶段明确不支持——需先设计「外部时钟桥接」才能重启（见 ADR-0003）。

**文档索引**：

| 文件 | 内容 |
|---|---|
| [technology-landscape.md](technology-landscape.md) | **技术选型与平台矩阵**；为何不能照搬 DLSS/FSR；WebGPU/WebNN 现状 |
| [overview.md](overview.md) | 拉取式帧源架构、管线顺序、与双路径关系 |
| [interpolation.md](interpolation.md) | RIFE 插帧；前瞻、epoch、seek、EOS |
| [super-resolution.md](super-resolution.md) | RT4KSR x2 实际部署图、精度和边界 |
| [runtime-and-budget.md](runtime-and-budget.md) | 能力探测 / 策略 / governor 三方职责 |
| [assets-and-licensing.md](assets-and-licensing.md) | 模型分发与许可证审查清单 |
| [feasibility.md](feasibility.md) | 性能预算与诚实的负面结论 |
| [../decisions/ADR-0003-ai-post-processing.md](../decisions/ADR-0003-ai-post-processing.md) | 架构决策记录 |

## 当前阶段

本特性已进入 Phase 7：postprocess 包包含拉取式链、WebGPU WGSL stage、governor、资产 manifest/哈希加载器和真实 RT4KSR/RIFE 上游权重。RIFE 资产为可锁定的 Practical-RIFE 4.25，而不是不存在于该上游的 4.6 文件。

浏览器硬件 WebGPU smoke、模型转换后的数值等价性和长时间性能矩阵仍按阶段验收记录标记，不把 fake GPU 测试冒充真实设备证据。

2026-11-14 的 Windows Chrome 实用化任务以 [公共配置与 SDK 示例](../api/ai-postprocess.md) 和 [真实视频验收报告](../development/ai-usability-acceptance-2026-11-14.md) 为准。当前只有完整 RT4KSR x2 和 Practical-RIFE 4.25；Anime4K 未实现。档位不会选择不同规模的网络，low 保留超分并关闭插帧，off 关闭两个阶段。

2026-11-15修订c917d284已完成Windows Chrome 157 / RTX 5070实用化验收：720p30超分x2、720p30插帧60和360p30组合至720p60，两种隔离环境共六组各1800秒有效AI长跑均达到原门槛。全部音频underrun/overflow和renderer fallback为零；丢帧、倍速、高分辨率/120FPS未达标及物理输出限制见 [性能边界](feasibility.md)。最终报告包含模型/源码/媒体/日志校验和测试退出记录。
