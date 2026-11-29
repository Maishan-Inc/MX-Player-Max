# RT4KSR：五个 deploy 卷积的空间配对（2026-11-29）

**范围：** Windows、Chrome 158.0.8127.37、物理 RTX 5070、驱动 32.0.16.1714。v8 source `548224a0ee2b21709245f5aec4cc4e32b1979260fe7da3bb726d05f2e12e9fd3`，demo `8e60a3e8386e0204aa484c2682a291c0eef275622cc17926fbb4a331cdc915bc`。[构建、模型、样本和浏览器身份][identity]。只在本机声明已测范围；输出提交/绘制完成不是物理扫描，PCM 消费不是物理首音。

## 选了什么、为什么

v7 的 47 项正式短测结束，45 项通过。失败的是 720p 组合 B 和非隔离 SDK 关闭绘制观察的对照；A 的隔离默认虽通过绝对值，仍比参考多 3 个丢帧和 4 个低速窗口。15 个长期前置中两项未过，**v7 的原六档、B、C 均无长期资格**。[v7 独立审计][v7audit]。v7 的灰阶切镜头能保持参考端点，闪光与平移仍有误差（641×359 灰度平移 SSIM 0.737、截幅闪光 0.761）；电影三时点能辨认片头、运动场景和片名，不能由截图推断整段无伪影。[四张结构图、九张自然图的缩略索引][contact] 是 v7 观察，不是 v8 新的电影试验。

- [v7 逐 pass 时间戳][profile]：原生端点 / 完整 RIFE 中间帧的 SR GPU pass sum 平均 5.41 / 5.53 ms。`upsample` 单层平均 1.35 / 1.43 ms，五个已折叠卷积合计约 3.3 ms。无插桩对照分别保留 120 次，不把 fence 或 RIFE 生成时间算成 SR 计算。
- 末层两个输出通道组共享一次输入采样的方案**未采用**。首版 WGSL 整数构造错误，[失败记录][cast]保留；[修正后的候选][channel] 16 组数值一致，RIFE 中间帧全图 p95 却从两侧 6.29 升至 6.49 ms，未达事前标准。
- [单独登记的五层空间配对候选][candidate]通过筛选后才加入正式代码。只对带 bias、零填充、stride 1 的 24→24、3×3 deploy 卷积配对横向像素；四个 body 保留标量 GELU，tail 无激活。两个像素按原 input-group / ky / kx / lane 顺序独立累加，每次仍写 rgba16float。奇数宽度最后只写左像素；末层、归一化和 PixelShuffle 不变。`Rt4kSrGraphExecutor.create({ ...options, deployConvolution: 'reference' })` 可切回原实现；不增加播放器配置、内存队列或在途输出数。

## 正式产物：数值与 GPU 时间

[验证计划][plan]和[逐周期报告][numeric]：同一份真实输入分别送参考和默认，1×1、17×9、641×359、1280×720，原生端点和完整 RIFE 的 .125/.5/.875 三相位。五层激活在其纹理被复用前复制，加上末层 48 通道与最终 RGBA8，**16 组 × 7 个逻辑输出的全部字节相同**，未检出非有限半精度值或 GPU 验证错误。另以未加读回观察点的正式模块计时：48 张真实运动帧、每输入类型每组 1 冷 / 3 预热 / 120 稳态，只记录 SR 的 15 个 pass。

| SR 输入 | 五层 GPU mean，参考前 / 默认 / 参考后 (ms) | 全图 GPU mean (ms) | 全图 GPU p95 (ms) |
|---|---:|---:|---:|
| 原生端点 | 3.15 / **1.96** / 3.19 | 5.19 / **3.87** / 5.26 | 5.44 / **4.39** / 5.51 |
| RIFE 中间帧 | 3.16 / **1.95** / 3.77 | 5.26 / **3.90** / 6.12 | 5.96 / **4.46** / 9.83 |

中间帧的后参考尾延迟较高，未剔除。相对较快的前参考，两个输入的整图均值分别下降 25.4% / 25.7%，均超过原门槛；不是整条播放链路提速 25%。独立的 PyTorch 参考比较也通过：RT4KSR 完整22层 / deploy12层最大误差 0.00465 / 0.00386，RIFE 4.25 从算子到整图均通过。

[identity]: evidence/rife-vp9-av1-2026-11-15/sr-deploy-production-v8-1795920487921/identity.json
[v7audit]: evidence/rife-vp9-av1-2026-11-15/spatial-residual-formal-analysis-v7.json
[contact]: evidence/rife-vp9-av1-2026-11-15/sr-upsample-group-pair/v7-review-contact.jpg
[profile]: evidence/rife-vp9-av1-2026-11-15/rt4ksr-node-attribution-v7-1795919899910/profile.json
[cast]: evidence/rife-vp9-av1-2026-11-15/sr-upsample-group-pair-1795920105834/candidate.json
[channel]: evidence/rife-vp9-av1-2026-11-15/sr-upsample-group-pair-cast-fix-1795920169685/candidate.json
[candidate]: evidence/rife-vp9-av1-2026-11-15/sr-deploy-spatial-pair-1795920258809/candidate.json
[plan]: evidence/rife-vp9-av1-2026-11-15/sr-deploy-engineering-v8/plan.md
[numeric]: evidence/rife-vp9-av1-2026-11-15/sr-deploy-production-v8-1795920487921/candidate.json

## 正式播放器：目标 B 的 60 秒双环境短测

完整 1280×720@30 运动视频和音频，经完整 RIFE 与 RT4KSR 输出 **2560×1440、目标 60 FPS**。两组都关闭主动降级，不加控制操作；保持音频主时钟、0.6 帧预算、最多两个在途 GPU 输出。逐快照检查实际输入/输出/画布尺寸和两个阶段，没有用较小的替代负载。

| 环境 | v7 → v8 平均提交 FPS | v8 完成绘制 FPS | PCM 实时率 | 观察期丢帧 / 欠载 / 溢出 | 低于 57 的约 1 秒窗口 | 最低窗口 / 最长连续低速 |
|---|---:|---:|---:|---:|---:|---:|
| 非隔离 / MessagePort | 56.86 → **60.02** | 60.02 | 100.014% | 0 / 0 / 0 | 0 / 60 | 59.14 FPS / 0 s |
| 隔离 / SAB | 54.37 → **58.95** | 58.96 | 100.023% | 0 / 0 / 0 | 10 / 60 | 53.30 FPS / 3.05 s |

v7 两组原判定均为失败；v8 两组达到原 57 FPS 和 97% PCM 平均门槛。两次运行是分别采集的，不是并行 A/B；拒绝以平均值宣称隔离组稳定 60 FPS。下图是累计提交计数除以实际快照时间，而不是用目标 FPS 绘图。

![v7 与 v8 两环境的窗口提交速率对照](evidence/rife-vp9-av1-2026-11-15/sr-deploy-engineering-v8/b-window-fps.png)

下一项性能验证是同一 v8 构建的 A：1× RIFE 默认与 GPU 检测参考各跑双环境 300 秒，核对尾段、低速窗口、丢帧及检测 p95，而非再跑一次相同的 B 以取更好成绩。C 的 1.25× 连续性、原六档及其余长测前置也需复核。**没有启动 1800 秒测试，也没有继承 v5/v7 的资格**。Firefox、物理 Safari、多机、HDR 保真及物理音画均不由此次 Windows Chrome 数据证明。

## 工程、Codec 和退出记录

- 全仓构建和类型检查通过，单元测试 **1025/1025（144 文件）**；质量脚本 57/57、发布脚本 28/28、20 个包的发布结构及供应链审计通过。VP8、VP9、dav1d 的独立资产审计也已运行。审计通过不是许可证批准。
- 实机 Chrome 回归：**AI 23/23，VP9 22/22，AV1 24/24**。独立[编解码案例审计](evidence/rife-vp9-av1-2026-11-15/sr-deploy-engineering-v8/codec-case-audit.json)覆盖 46 份案例证据，核对 VP9 120 帧、AV1 420 帧与软件参考，以及 4 个带 Opus 的连续播放案例、18 个回退案例。VP9/dav1d WASM 公开分发仍为 **restricted**；不从像素或色彩标签推断 HDR 已保真。
- [正式结果摘要与原始报告哈希](evidence/rife-vp9-av1-2026-11-15/sr-deploy-engineering-v8/focused-summary.json)，[677 项源码及 64 项冻结资产清单](evidence/rife-vp9-av1-2026-11-15/sr-deploy-engineering-v8/source-inventory.json)。七个本轮任务全部退出；结束时源码及 demo 指纹与开始一致，无本任务残留进程和监听端口，原有用户 Chrome 根进程仍在。
