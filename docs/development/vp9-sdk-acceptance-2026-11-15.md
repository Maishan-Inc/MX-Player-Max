# VP9 SDK 接入验收

2026-11-29 v8：VP9 22/22 Chrome 回归，双环境合计 120 解码帧的完整可见平面与参考相同。本次修改是 SR 算子，不扩展 Codec 声明；公开 WASM 仍 restricted。见[v8 同构建实测记录](sr-deploy-spatial-pair-v8.md)。

2026-11-29：当前 v6 Chrome 158.0.8127.37 专项 **22/22**。连续片源为 **320×180**，641×359 是连续工装的画布，也是独立奇数像素测试的源尺寸。120 帧 P0/P2 完整可见面与软件参考一致；VP9 工装未核验色彩标签，不推断 HDR。见[本修订原始数据核查](evidence/rife-vp9-av1-2026-11-15/v6-a-and-codec-evidence-2026-11-29.md)。公开资产仍 restricted。

2026-11-22 最新共同修订source6d0e372b… / demo3f4d8a8e…，Chrome158.0.8127.36的[独立22项专项](evidence/rife-vp9-av1-2026-11-15/source-feature-codecs-review-2026-11-21-v1.md)已通过：120帧完整visible plane零差、真实Opus、正式候选与Worker/epoch/回退。公开WASM仍restricted，threaded host glue、法律审查及独立机器重建各自pending；10-bit输出不推断HDR。AI本修订十例9/10及其音频/持续低速限制见[本次交付](evidence/rife-vp9-av1-2026-11-15/source-feature-final-2026-11-22-1795279954773/delivery-final.md)，不外推为VP9长期吞吐。下方为各自历史记录。

2026-11-15，Windows Chrome157.0.8103.51。技术接入完成；公开发布仍 restricted。最终阶段二源码`b2e73cee51a9d897cdc6f7cefdf10d3e3b6f4bc08c2c7be1e50819c6898d5032`首尾一致，最终[身份与报告](evidence/rife-vp9-av1-2026-11-15/vp9-final-1794737881941/report.json)记录工装、媒体及三份真实WASM的SHA-256。

三阶段共同修订复核：`2f5e347c08def6d1cc6fd04532b89280f5860a86ecfedbeab81c30a3753daf70` 的独立 [22项完整Chrome报告](evidence/rife-vp9-av1-2026-11-15/vp9-final-1794740404450/report.json) 再次以0退出、源码首尾一致。它包含自身的像素、音频、候选与生命周期证据，没有与阶段二旧修订拼接；发布仍restricted，实际可用范围和审批限制不扩张。

**最新总交付状态（11-16）**：用户已明确恢复GPU工作，VP9专项证据和restricted审查状态保持。共同AI原能力长期资格4/6；非隔离360p组合因AudioWorklet underrun失败，隔离组合未执行，新AI性能目标仍失败。独立模型队列与大时间戳探测已完成，不代表VP9新增吞吐或整体完成。[恢复证据与退出记录](rife-vp9-av1-resume-evidence-2026-11-16.md)确认此次任务进程/端口已退出，用户Chrome保留；后续工作须建立独立新证据。

公共类型先行，`WasmVideoDecoderRegistration`和`MXPlayerOptions.wasmVideoDecoders`将已有libvpx VP9切片接入正式Core组合边界。普通播放优先Native，实际验证WebCodecs帧路径优先，专用WASM视频作为后备；失败候选先关闭再提交下一候选，不提交旧事件。视频WASM可以使用实际验证可用的既有WebCodecs音频，独立验证Codec/声道范围并在候选标明`audioBackend`，不宣称WASM音频实现。只在进入WASM后探测Threads/SIMD/SAB/Worker。

22项Chrome最终矩阵通过：两profile×有/无音轨×两环境Core完整播放、连续Seek/reset、源替换和EOS；正常MXPlayer Native/WebCodecs路径与restricted默认审查零请求；8/10-bit Worker转移和像素。四组profile0/2×双环境各30张完整visible平面与当前Chrome `VideoDecoder prefer-software`参考逐帧SHA完全一致，不能据I420P10推断HDR已保真。

| 320×180、30FPS VP9＋Opus | 非隔离 | 隔离 |
|---|---:|---:|
| 连续真实播放秒数 | 40.013200 | 40.019315 |
| 成功canvas提交FPS | 29.915128 | 29.910557 |
| 真实PCM实时率 | 99.979507% | 99.964230% |
| renderer丢帧/invalid/fallback | 0/0/0 | 0/0/0 |
| audio underrun/overflow | 0/0 | 0/0 |

媒体为既有真实压缩VP9/Opus样本连续remux的40秒源，重复内容但无播放器循环Seek或重新编码；生成命令、源及输出SHA在`tests/media/generated/vp9/vp9-p0-opus-continuous-40s-attempt2-source.json`。窗口、队列、真实PCM及AudioContext曲线在原报告中。通过原95%提交和97%PCM门槛；这里只证明对应尺寸的40秒播放，未测720p吞吐、30分钟VP9、物理屏幕/扬声器或跨浏览器性能。

两个真实WASM专项单测从保留的641×359压缩key/delta构建不可见参考＋可见delta superframe，最终像素与逐包解码SHA零差；profile0/2 show-existing引用输出等于原关键帧，`4_500_000_000us` PTS不截断；20次reset/flush、EOS和损坏输入保持稳定错误及空decode队列。该派生包验证边界语法，不冒称自然编码器alt-ref语料已全部覆盖。MXWF既有plane/stride/重叠/矩形边界单元继续通过。

全仓自动重计892单元；Core171、libvpx32、策略36，质量35、release合同28及完整类型/构建通过。三资产审计：single425535bytes/SHA`1d794a4e47b6fc128e10ce5f950881786e90a0770334a6ea3d103832ca68f975`、SIMD469852/SHA`8af5276252bbfda07eb57e00062f555aca2f8013b518800f23bcf6988c610557`、threaded468098/SHA`4a63f254743e627eaec39e3ad7787f03c68f69d017b03b6c2ad98de1974b9c15`。前两份zero imports，threaded14 imports；隔离环境真实初始化失败后按顺序回退SIMD，未伪造pthread host。

所有旧失败保留：工装未play即await read被停止、错误sessionEpoch断言、开发Worker缺COEP、一次`ERR_NO_BUFFER_SPACE`环境请求、Manager family字符串调用错误、新superframe可见输出假设与深比较超时、缺自动bitstream-filter导致的首个remux失败。它们各自按原判定保存，不与最终22通过拼接。最终driver退出0，测试Chrome/Node与4189服务退出检查继续进入本轮总交付记录；用户Chrome不关闭。

生产正常SDK继续过滤restricted注册；独立本地Worker和Core依赖审查注入允许内部技术验证，未修改approved法律记录。VP9二进制不进入npm、Browser、Pages、Docker或正常demo/public。许可证/专利发布审查、独立clean-room可复现重建及threaded host glue仍缺，Firefox/latest-1与物理Safari独立pending。公共接口与可运行内部入口见[WASM API](../api/wasm-decoders.md)。三阶段共同最终修订的回归及AI1800秒矩阵仍需完成。
