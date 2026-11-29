# @mx-player-max/demux

Range Loader、容器探测、轨道解析和压缩包输出边界。解封装与 Codec 解码严格分离。

## Phase 2 能力

- `FileRangeLoader`：只读取 `File.slice()` 对应的半开字节范围，支持 AbortSignal、有界并发、缓存和幂等关闭。
- `HttpRangeLoader`：只接受 HTTP(S) URL 和精确的 `206 Partial Content`，严格校验 `Content-Range`、可用的 `Content-Length`、响应体长度、ETag 与源总长度。
- `LruRangeCache`：按源身份、ETag 和精确范围隔离，限制条目数与总字节数，读写均复制数据。
- `probeContainer`：根据 magic bytes 选择 MP4、Matroska 或 WebM adapter，不使用文件扩展名作结论。
- `Demuxer`：输出未解码的 `DemuxPacket`，包含微秒 PTS、nullable duration、轨道、关键帧和压缩数据。
- `DemuxWorkerController`：提供 `start/read/seek/close`、session/epoch 隔离和关闭后的迟到消息抑制。

## Range 读取

```ts
import {
  FileRangeLoader,
  HttpRangeLoader,
  LruRangeCache,
} from '@mx-player-max/demux'

const cache = new LruRangeCache({ maxEntries: 64, maxBytes: 16 * 1024 * 1024 })
const local = new FileRangeLoader(file, { cache, maxConcurrentReads: 4 })
const remote = new HttpRangeLoader('https://media.example/video.mp4', {
  cache,
  credentials: 'omit',
  retry: { maxRetries: 2, baseDelayMs: 50, maxDelayMs: 1_000 },
})

const result = await remote.read({ start: 0, endExclusive: 4096 })
```

调用方不能覆盖 `Range`、`If-Range`、`Content-Length` 等受控请求头。`200 OK` 不会被当作 Range 成功。默认重试仅覆盖同源/明确网络失败和 `5xx`；CORS、重定向、4xx、协议错误与取消不重试。

`If-Range` 只接受强 ETag。`W/` 开头的弱 ETag 仍可用于响应版本比较，但不会发送到 `If-Range`，避免违反 HTTP validator 语义。

浏览器 Fetch 无法可靠区分跨源 CORS 拒绝与被安全边界隐藏的跨源 DNS/连接故障。实现将跨源 fetch 拒绝映射为 `RANGE_CORS_FAILED`，明确离线或同源失败映射为 `RANGE_NETWORK_FAILED`。

## 容器边界

```ts
import { createRangeLoader, probeContainer } from '@mx-player-max/demux'

const loader = createRangeLoader({ kind: 'file', file })
const { metadata, demuxer } = await probeContainer(loader)
const packets = await demuxer.next()
await demuxer.seek(5_000_000)
demuxer.close()
loader.close()
```

Matroska/WebM 支持 EBML Header、未知长度 Segment/Cluster、Info、Tracks、SimpleBlock、BlockGroup、四种 lacing 和 Cues。无 Cues seek 使用受字节预算限制的 Cluster 前向扫描。WebM 必须由 `DocType=webm` 识别。

超过探测前向扫描预算的文件在识别 Info、Tracks 和前两个 Cluster 后按需继续读取，不把未索引尾部当作 EOF。
SeekHead 的 Cues 位置先校验 Segment 边界和目标元素类型，再读取受元数据预算限制的索引；有索引的 seek
按目标 Cluster 开始顺序读取，往回 seek 不会跳过中间 Cluster。无索引远距离 seek 仍受原前向扫描预算限制。
延迟读取时遇到损坏尾部会返回稳定容器错误。已知源/父元素边界内的 EBML Header 最多合并读取 12 字节，
不超过 `maxReadRangeBytes`；未知长度或更小预算继续按字段读取。

Cluster packet 读取使用一次操作内的 64 KiB 有界预读窗口，合并相邻 EBML 字段的 Range 请求。
窗口不跨 Cluster 边界，仍受 `maxReadRangeBytes` 约束；大 packet 分段读取，不整体缓存 Cluster。
返回数据保留独立所有权，重新加载窗口时继续校验源长度。Probe/MP4 不启用 Cluster 预读；
EBML Header 的 12 字节合并读取仍限制在源/父元素内。

MP4 支持 `ftyp/moov/trak/mdia/minf/stbl/mdat`、32/64 位 box size、合法 `size=0`、尾部 `moov`、Codec 配置以及 `stts/ctts/stsc/stsz/stco/co64/stss`。Probe 跳过 `mdat` 正文。fMP4 可被识别并输出初始化段轨道信息，但 Phase 2 不实现 fragment packet 流或 MSE 播放。

MP4 的一次 `next()` 先按 DTS 选择最多 32 个压缩包，再按文件 offset 合并同一 `mdat` 内相邻正文读取，
每个合并 span 不超过 `min(64 KiB, maxReadRangeBytes)`。读取顺序不改变返回的轨道/DTS 顺序和 PTS，
每个 packet 保留独立字节所有权。大 packet 继续按原 Range 预算分段，零大小 packet 保留；
合并 span 不跨 `mdat`，不整体缓存 `mdat`，临时 span 不保留到下一次读取或 seek。
原 Worker 字节预算仍按实际压缩包大小执行；一次批次的 Range 失败不会推进任何未交付包的游标。
该机制减少多轨电影首次播放的串行小 Range 等待，实际音频与 AI 资格仍以源码绑定的
[当前验收记录](../../docs/development/rife-round2-acceptance-2026-11-15.md) 为准。

`stts` 允许零解码时间增量，保留编码器尾样本的压缩数据和零时长；展开仍受 `stsz` 样本数与索引预算限制。视频 `frameRate` 从经过校验的非零时长样本计算平均解码帧率，供 AI `auto` 节奏使用；逐帧调度仍以实际 PTS 为准。

AAC-LC 的采样率和声道数取自 AudioSpecificConfig，避免旧 `mp4a` 样本描述将 5.1 错报为双声道。自定义音频目前只接受单声道/双声道；多声道文件可使用原生播放路径。

未知 CodecID/FourCC 会按原值保留，不会用容器名或猜测值填充 `TrackInfo.codec`。

## 默认资源预算

| 项目 | 默认值 |
|---|---:|
| 单次 Range | 8 MiB |
| 可缓冲元数据元素 | 16 MiB |
| box/EBML 声明 span | 1 TiB |
| 嵌套深度 | 16 |
| 轨道 | 64 |
| 单 packet | 32 MiB |
| 关键帧索引 | 250,000 |
| 无索引前向扫描 | 64 MiB |
| 单次 Worker packet 消息 | 32 MiB |

大于单次 Range 但仍在缓冲预算内的数据通过多个精确 Range 读取。`Segment`、`Cluster` 和 `mdat` 不整体分配。

## Worker

模块 Worker 入口通过 `@mx-player-max/demux/worker` 导出。所有请求与响应携带 `sessionId`、`epoch` 和 `requestId`。seek 必须使用递增 epoch；close 会中止 Loader、关闭 Demuxer，并抑制旧 epoch 的异步结果。

该包不构造 `VideoDecoder`、`AudioDecoder`、HTMLVideo、MediaSource、Renderer、AudioWorklet，也不下载或实例化 WASM。
