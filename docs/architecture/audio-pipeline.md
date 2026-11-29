# 音频管线

## 1. 两种音频模式

`NativeMediaPipeline` 让 HTMLVideo/HTMLAudio 负责解码、输出和音画同步。`CustomMediaPipeline` 才启动自建音频管线。Phase 5 只实现 AAC、Opus、MP3 WebCodecs 路径；Vorbis/FLAC/PCM 和 WASM 留作扩展，不在本阶段宣称支持。

```text
EncodedAudioChunk
        ↓
AudioDecoder / WASM Audio Decoder
        ↓
AudioData 或 Float32 PCM
        ↓
Audio Frame Adapter
        ↓
PCM Ring Buffer
        ↓
AudioWorkletProcessor
        ↓
AudioContext 输出
```

## 2. 首阶段 Codec

AAC 使用完整 `mp4a.40.*` + ASC；Opus 使用探测得到的 Codec 与 OpusHead/dOps；MP3 使用 `mp3` 且无 description。AC-3、E-AC-3、DTS、TrueHD、Vorbis、FLAC、PCM 和对象音频不扩大到 Phase 5。

WebCodecs `AudioDecoder` 必须对具体配置调用 `isConfigSupported`，不能只判断接口存在。WASM 解码器输出标准化 PCM，不能把浏览器音频设备操作塞进 WASM。

## 3. AudioWorklet 与缓冲

共享 ring 使用同一 `reset.progressIntervalFrames: 512` 协商，在当前 epoch 握手后约每 512 个实际消费的输入帧发布进度。主线程以原子计数更新样本时钟，消息只是唤醒；进度载荷不得超过当前原子值，旧 epoch、非法或无实际增长的通知被忽略。reset 退休旧 descriptor 并重新协商，暂停不消费，close 清除支持状态。`pcmProgressSupported` 在两种传输上都表示当前 epoch 的真实消费反馈已经协商；共享路径仍不合并 PCM。

MessagePort的当前epoch reset可请求每512输入样本进度，Worklet显式握手后报告真实累计消费。完整块ACK只释放消息槽，进度或ACK造成的样本增量恰好计一次；ACK零增量仍通知生产者可用容量。Core可把已经held的兼容连续PCM合并到最多60ms，不等待新数据。旧Worklet无握手保持单块，SAB不合并；启动150ms、8消息、低水位500ms及2秒总PCM上限不变。非法/倒退/重复/未来/旧epoch进度忽略，reset/close清空累计状态。受控停顿实验不等于已确认全部历史欠载根因。

主线程不为每个压缩包创建独立播放节点。解码线程将 PCM 写入有界 ring buffer，AudioWorklet 按音频设备时钟消费。跨源隔离时优先使用 SharedArrayBuffer；未隔离时使用 MessagePort 分块缓冲。

统一 PCM 为明确声道顺序的 interleaved Float32；mono/stereo 正确转换，未知布局拒绝。流式重采样保留 fractional phase，禁止逐块独立取整。SAB 只在 `crossOriginIsolated && SharedArrayBuffer` 能力确认后启用，其他环境使用有界 transferable MessagePort + sequence/epoch/ack。`process()` 不网络、不 Promise、不日志、不无界分配。

共享ring的生产者原子增加可用帧，消费者先发布自己的read cursor，再原子减去当前quantum实际消费量。消费初始快照末尾时可读取新发布样本，避免覆盖并发增量或对已有样本误报欠载。reset先准备相同容量的新SAB并关闭旧descriptor，再以`shared-init`/`reset`通知Worklet；新存储保持暂停直到当前epoch播放消息。关闭不清写仍在途的旧游标/计数，已退休quantum不触及新存储。直接ring使用者必须在reset后更新descriptor；正常pause/resume保留fractional phase。

生产者只接受首次写入或reset确定的当前epoch；旧epoch返回`AUDIO_OPERATION_FAILED`且不改变样本与计数。reset分配失败使用相同稳定错误码，分配成功前保留旧存储。倍速请求的输入前进量大于本地可用量时，消费者再次读取原子发布的样本数，避免1.25倍速在快照边界少推进一个已存在的输入样本。

## 4. 音画同步

音频低于补充水位时可以暂时绕过视频低水位滞回，避免复用流中的视频包阻塞后续音频；视频硬容量、
时长和 decode queue 限制仍生效。欠载恢复以当前 epoch 的实际 PCM 消费为准，SAB 在计数发布后
发送一次恢复通知，MessagePort 使用 ack；时钟 getter 不发送回调，暂停/旧 epoch 消息不恢复播放。

视频达到硬容量时，复用流的压缩包调度保持每个轨道内部顺序，先补充后续音频包。等待同一个
视频包期间允许一次额外 Demux 响应；只有真实消费帧数增长且音频仍需补充时，才恢复一次前读资格。
持有的压缩包合计不超过原 32 MiB 和 65536 个；无消费增长的容量通知或没有音频的响应不会触发无限向前扫描。
超预算返回 `WEBCODECS_WORKER_FAILED`，不扩大解码帧队列。通知增加的有界唤醒成本和长期欠载仍需真实播放验证。

有音频时 `AudioContext.currentTime` 是主时钟；无音频时使用媒体墙钟。视频渲染器根据音频时钟等待、显示或丢弃帧。每次 seek、轨道切换和 decoder reset 都递增 epoch，旧音频块和旧视频帧不得继续输出。

`play()` 遵守 AudioContext resume 和启动缓冲；pause 停止新 feed 但保留有界缓存；倍速原子更新消费率和时钟映射，当前明确不保音调。seek 提升统一 epoch、清空 Worklet/ring、reset/reconfigure decoder，target 前完整 block 丢弃、跨越 block sample 裁剪。Demux EOS 后双 flush，实际 PCM drain 与视频 queue drain 后才 ended。close 关闭 decoder、AudioData、Context、Worklet、Gain、Port、Worker、timer 和 pending Promise；已交付 VideoFrame 不回收。
# PCM 时间戳连续性（2026-11-14）

解码后的PCM必须按来源时间戳对齐累计样本时间线，再送入AudioWorklet。容器毫秒取整允许1ms误差，真实重叠按样本裁剪、完全重复块丢弃，有界间隙填静音；超过1秒的间隙拒绝并要求新epoch。仅连续拼接每个完整Opus解码块会把重复重封装的重叠尾包重复播放，让音频主时钟逐渐领先视频并耗尽AI的下一帧前瞻。Seek/reset清除累计时间线。

音频EOF在decoder flush成功且holdback全部入队之后通过Worklet控制消息传播，顺序排在最后的PCM后。最后块耗尽后的静音不是underrun；真正的非EOS欠载继续计数。若视频比音频更长，PCM耗尽后用同一AudioContext的时间推进剩余视频尾段，实际`renderedFrames`停止增加，不填造PCM、不切换到媒体墙钟。终止尾段支持暂停和倍速；seek/reset清除尾段和Worklet EOF，旧epoch通知不影响新媒体。
