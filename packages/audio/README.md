# @mx-player-max/audio

共享 PCM 也在当前 epoch 的 `reset` 中协商 `progressIntervalFrames: 512`，握手后按真实输入消费发布有界进度，正常缓冲未耗尽时即可通知补帧。共享原子消费计数是权威值，通知只负责唤醒；非法、超前及旧 epoch 通知不推进时钟，未增长的计数不重复通知。`AudioOutputLike.pcmProgressSupported` 在共享与 MessagePort 路径均表示当前 epoch 已完成协商，reset 重新握手，close 清除状态。512 是输入消费帧间隔，倍速下不按输出 quantum 长度计数；暂停不产生消费进度。

MessagePort在reset时可协商`progressIntervalFrames: 512`。当前Worklet回复`progress-ready`，再按实际消费的累计输入样本发送`progress`；时钟不按墙钟推算。`pendingFrames`扣除已消费样本，`pendingBlocks`仅在完整ACK后减少；ACK可以产生零增量容量通知，不能双计。非法、重复、未来和旧epoch进度被拒绝，reset/close清理累计状态。旧自定义Worklet没有握手时继续完整ACK，`AudioOutputLike.pcmProgressSupported`为可选且默认为不支持。

`coalescePcmBlocks(blocks, maximumFrames)`返回连续兼容的已持有前缀及`blockCount`，复制原Float32位模式，不等待新PCM。单块超过分组上限保持原块，空列表返回null，非法PCM返回`WEBCODECS_AUDIO_DATA_INVALID`。Core仅在MessagePort完成进度握手后以最多60ms合并holdback，保留原启动/消息/低水位/总缓冲预算，SAB不合并。实际Chrome与长期状态见`docs/development/evidence/rife-vp9-av1-2026-11-15/checkpoint-clock-wakeup-2026-11-16.md`。

Phase 5 音频边界：`AudioData.copyTo()` → interleaved Float32 PCM → 状态保持的线性流式重采样 → 有界 PCM ring → `AudioWorkletNode → GainNode → destination`。

所有权：decoder 输出的 `AudioData` 转移给 PCM 层，copy 完立即 `close()`；stale/preroll/非法/close 后迟到的数据也立即关闭，公共事件不广播 `AudioData` 或 PCM。Phase 5 只启用 mono/stereo；未知多声道布局拒绝，不猜测 downmix。

默认限制：decode queue 16、PCM 2,000,000 微秒、低水位 500,000 微秒、启动缓冲 150,000 微秒、MessagePort pending 8 blocks、operation timeout 10 秒；配置值有硬上限，overflow 返回 `AUDIO_BUFFER_OVERFLOW`，underrun 输出静音并记 stats。重采样保留跨 block fractional phase，长期样本误差有界；当前倍速改变消费率，不实现保音调 time-stretch，不声明 `preservesPitch`。

跨源隔离且能力快照确认 `SharedArrayBuffer` 时使用 SAB/Atomics ring；否则使用有界 transferable MessagePort，带 sequence/epoch/consumed ack。AudioWorklet `process()` 不访问网络、不等待 Promise、不打印日志。AudioContext resume 被浏览器阻止时返回 `AUDIO_AUTOPLAY_BLOCKED`。

SAB生产者以原子加法发布样本，消费者在发布read cursor后以原子减法释放实际消费帧，不用旧可用量覆盖并发写入。一个quantum耗尽初始快照时重新读取已发布样本，仍只计算实际消费。`SharedPcmRingBuffer.reset(epoch)`现在关闭旧descriptor并分配相同容量的全新暂停存储；直接使用ring的调用方必须重新取得`descriptor`并向消费者发送`shared-init`后再恢复。`AudioWorkletOutput.reset()`自动完成此顺序。旧在途quantum不写入新epoch计数，已观测到关闭的输出清零，reset/close不在原共享内存上清游标或可用量。每个活跃ring仍保持原2秒预算，退休存储随旧descriptor释放；这些交错回归不构成Chrome长期性能证明。

共享ring在首次写入或reset时固定当前epoch，旧epoch写入返回`AUDIO_OPERATION_FAILED`并保留当前PCM。reset分配失败也返回该稳定错误码，旧descriptor和已缓冲样本保持可用。倍速消费请求跨越初始可用量时，Worklet重新读取生产者已经发布的样本再决定实际前进量，保留1.25倍速的fractional phase与样本顺序。

有音频时 `AudioSampleClock` 按实际消费 sample frames 推进；pause 冻结，resume 建立新运行状态，seek reset anchor/counter/epoch。解码器EOF且所有PCM耗尽后，`finish()`仅用AudioContext计时剩余静音视频尾段，不增加实际`renderedFrames`或生成模拟PCM；pause、倍速和新epoch继续生效。无音频使用可暂停、可 seek、可调速的 `MediaWallClock` (`performance.now()`)。`VideoFrameScheduler` 只输出 wait/present/drop 契约，不创建 Renderer；Phase 6 才呈现画面。

欠载后的 PCM 实际消费使输出恢复 `running`。SAB 在共享计数发布后发送一次恢复通知，MessagePort
使用消费确认；入队不等于恢复，暂停及旧 epoch 通知不能恢复输出。缓冲期间调整倍速保留播放意图。
## 时间戳连续性

`PcmStreamProcessor` 以首块时间戳和累计输出样本建立连续时间线。容器毫秒取整误差在1ms内吸收，实际重叠按样本裁剪、重复块丢弃，1秒以内的间隙填充静音；更大的间隙返回 `WEBCODECS_AUDIO_DATA_INVALID`，需要 reset/新 epoch。Seek 和 epoch 变化清除时间线，避免压缩流重复重封装的音频尾包让样本主时钟逐渐超前视频。

`process(data, epoch, trimBefore, sourceTimestamp)` 可接收decoder提供的来源时间戳；默认使用AudioData时间戳。Opus必须传入adapter保留的来源值，避免浏览器自行连续生成的输出时间戳掩盖重叠。

`AudioOutputLike.finish(epoch)`在decoder flush完成、全部holdback已入队之后发送有序`end-of-stream`通知。两种Worklet传输正常耗尽最后PCM后只报告一次terminal drain，静音余量不记underrun；实际非EOS欠载仍计数。EOF后不能继续enqueue，reset清除终止状态，旧epoch终止通知无效。MessagePort和SAB的实际PCM计数、缓冲边界及音频主时钟保持。
