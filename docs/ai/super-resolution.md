# RT4KSR x2 超分

当前实现使用锁定的真实 RT4KSR x2 MXAI 权重。Anime4K、轻量网络和其他倍率尚未接入。所有档位采用同一完整模型；不能把档位名称当成不同层数或独立性能承诺。

上游训练图包含 PixelUnshuffle、LayerNorm、线性 expand/fea/reduce 残差块、GELU 和 PixelShuffle。运行时在 CPU Float64 中折叠线性块，保留恒等残差与 per-channel bias padding 的数学语义，将 22 层图转换为 12 层部署图。权重仍来自相同模型，折叠后的完整输出须通过上游 PyTorch oracle。GPU 使用 f32 运算和 rgba16float 激活；这不是未经验证的 RIFE 半精度路径。

卷积权重按四输出通道打包，参数每帧批量写入统一 buffer；一张图只提交一个 encoder，并在末尾等待 GPU 完成。激活和输出使用资源池，视频上传缓存借用两帧 VideoFrame，只拥有上传纹理。输入分辨率改变时修剪旧空闲资源。奇数输入右下补零至偶数，再将输出裁为原始宽高的两倍；真实 GPU 边界验证比较隐式和显式补零结果。

插帧输出直接交给超分，GPU 中间帧被替换后由 AiPipeline 归还；最终帧由呈现消费者归还。字幕独立覆盖在 canvas 上，不进入网络。VideoFrame 由浏览器转换至 RGB 上传纹理；当前 SDR 路径不保证 HDR、广色域或 DRM 内容。

`auto` 和 `x2` 都请求完整 x2 模型。配置、帧预算、校准、降级及诊断见 [API](../api/ai-postprocess.md)。720p→1440p、1080p→4K 的真实视频实测见 [Windows Chrome 验收](../development/ai-usability-acceptance-2026-11-14.md)，不能用论文或其他产品的耗时代替本项目结果。

验证命令：`pnpm quality:webgpu:oracle` 比较原图和部署图；`node scripts/quality/webgpu-ai-boundaries.mjs` 验证奇数边界。须先构建，并在 Windows 使用项目路径隔离脚本及 `MXP_WEBGPU_CHANNEL=chrome`。
