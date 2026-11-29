# PCM 消费进度与已解码交接

生产 source `78b70340173166a36f520cef0c8fe6482d0959169700373f849503149efc479e`，demo `bf0e5fab1cdb2b9f7f576c8f740bac9b18dd72722b4b0671c0131d43c5319358`。当前957单元/135文件、严格类型/构建和计数漂移通过；生产短测已结束，原能力长测前置通过，六组1800秒串行长测已开始，长期资格尚未建立。隔离相对稳定性与新组合/持续倍速仍失败，见[最新检查点](evidence/rife-vp9-av1-2026-11-15/checkpoint-audio-handoff-longs-2026-11-16.md)。

旧MessagePort一次只能有8个未确认块；20ms块仅覆盖约160ms。只合并到60ms会使原整块ACK时钟滞后约58.667ms。新协议reset可携带`progressIntervalFrames: 512`，当前Worklet明确回复`progress-ready`后按实际累计消费输入样本报告`progress`。完整块ACK仍只释放slot；消费增量计一次，ACK零增量也通知容量。非法、未来、倒退、重复和旧epoch进度无效。暂停保留采样phase；reset/close清除累计/协商；EOS正常排空不记欠载。旧Worklet无握手继续原块确认。

Core仅合并已经解码、已经held、连续且声道/采样率/epoch兼容的前缀，最多60ms，不等待新PCM。合并复制Float32原位模式，样本数、时间戳与duration保持；SAB无需合并。公共`coalescePcmBlocks`拒绝非法块，单块超过分组上限保持原块。启动150ms、8消息、低水位500ms、2秒总PCM、50ms视频迟到和0.6 AI预算不变。

## 独立实验

[事前条件](evidence/rife-vp9-av1-2026-11-15/audio-handoff-candidate-preregistered-v1.md)在实现前固定。原CPU时钟六组20/40/60ms×1/1.25x落后16.667–58.667ms；候选真实transport/worklet类以合成PCM核对逐样本序列与实际消费，最大落后8–10ms，通过原≤12ms合同。部分进度不释放slot，完整ACK不双计，旧Worklet兼容和epoch输入边界通过。CPU不是实际AudioContext或GPU性能证据。

[独立SDK实验分析](evidence/rife-vp9-av1-2026-11-15/audio-handoff-sdk-analysis-v1.json)记录完整模型、原尺寸、真实解码/GPU/AudioWorklet和PCM。220ms主线程停顿前原路径已交接160ms，真实underrun1；候选已交接356ms，underrun0，整段59.696198FPS。两者renderer丢帧1完整保留。自然电影SR40秒23.995646FPS，组合双环境各120秒60.002330/60.011483FPS，PCM约100%，零欠载/丢帧。它们包含诊断插桩和独立构建，不代替无插桩生产资格。

采用前新增回归在旧实现上音频11失败、Core1失败/3通过，原日志保留。采用后公共输入边界、close计数清理和Output真实进度转发也有单元回归；全仓957项通过。一次完整单测失败来自旧reset断言没有新协商字段，原JSON保留，按新协议更新断言后通过，没有放宽性能或数值门槛。

## 当前验证与限制

[生产短测status](evidence/rife-vp9-av1-2026-11-15/audio-handoff-production-validation-1794769574990/status.json)从必需电影门禁开始，再做原六组、Codec/AI/数值/稳定性/profile和持续性能边界。每门禁同修订单次，硬失败停止；新性能边界不能分类为通过。全部前置通过后才允许各1800秒原能力长测。

旧8bba电影音频失败、旧2f5e非隔离组合长期失败、全部性能失败及各原判定保持。受控实验只证明此交接容量在220ms主线程停顿下的行为，不证明历史OS/GPU/线程停顿原因，也不保证任意长停顿或物理扬声器输出。VP9/AV1仍restricted；线程host glue、独立机器构建/法务及其他实机浏览器资格未新增。最新进程与完整身份见[检查点](evidence/rife-vp9-av1-2026-11-15/checkpoint-clock-wakeup-2026-11-16.md)。
