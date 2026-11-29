# dav1d AV1 专用 WASM 技术验收

2026-11-29 v8：AV1 24/24 Chrome 回归，双环境合计 420 帧的可见平面、输出标签等与参考核对。本次修改是 SR 算子，不扩展 Codec 声明；公开 WASM 仍 restricted。见[v8 同构建实测记录](sr-deploy-spatial-pair-v8.md)。

2026-11-29：当前 v6 Chrome 158.0.8127.37 专项 **24/24**。两个环境的连续 Main8/Opus 解码片源均为 **320×180**；画布为641×359，另外单独验证641×359奇数像素。420 帧完整可见面及已测色彩标签一致。见[本修订原始数据核查](evidence/rife-vp9-av1-2026-11-15/v6-a-and-codec-evidence-2026-11-29.md)。可运行 single/SIMD；threaded 未纳入运行时声明，公开资产仍 restricted。

2026-11-22 最新共同修订source6d0e372b… / demo3f4d8a8e…，Chrome158.0.8127.36的[独立24项专项](evidence/rife-vp9-av1-2026-11-15/source-feature-codecs-review-2026-11-21-v1.md)已通过，420帧像素/色彩标签零差、MP4/WebM/odd、真实Opus和Worker/候选回退有独立证据。dav1d Main8-bit非单色420的真实single/SIMD可用；threaded、10-bit、grain/HDR范围继续排除，公开WASM restricted，法律审查与独立机器重建未完成。AI本修订长测与完整退出见[本次交付](evidence/rife-vp9-av1-2026-11-15/source-feature-final-2026-11-22-1795279954773/delivery-final.md)，不构成AV1的720p或长期吞吐资格。下方为各自历史记录。

## 当前状态

技术实现与 Windows 当前Chrome专项验收已完成；320×180/30FPS双环境各40秒性能达标，公开发布仍restricted，线程host glue、法律审查、独立机器重建及未测色彩范围分别pending。三阶段共同源码 `2f5e347c08def6d1cc6fd04532b89280f5860a86ecfedbeab81c30a3753daf70` 的独立 [24项完整Chrome报告](evidence/rife-vp9-av1-2026-11-15/av1-1794740544476/report.json) 再次以0退出、源码首尾一致，使用当前v2 single/SIMD资产。像素/色彩、MP4/WebM/odd、SDK候选与真实音频均由这次完整矩阵单独验证；没有与早期版本拼接。AI长期矩阵另见[共同任务](rife-vp9-av1-tasks-2026-11-15.md)。

**最新总交付状态（11-16）**：用户已明确恢复GPU工作，AV1专项技术结论、Main8-bit420范围和restricted审查状态保持。共同AI原能力长期资格4/6，非隔离360p组合出现AudioWorklet underrun而失败，隔离组合未执行；新AI性能目标仍未达标。独立模型队列与2200秒时间轴探测已完成，不能据此声明AV1新增长期吞吐或整体完成。[恢复证据与退出记录](rife-vp9-av1-resume-evidence-2026-11-16.md)保存同修订结果、失败和身份，用户Chrome保留，源码/模型/WASM/demo未改变。

以下保留第三阶段开始时的历史基线与开发记录，最终状态以本段及18:57完整验收为准。

技术实现进行中，性能与Chrome SDK全链路验收待完成；生产资产保持restricted。阶段二结束时重算源码仍为`b2e73cee51a9d897cdc6f7cefdf10d3e3b6f4bc08c2c7be1e50819c6898d5032`，未恢复旧AI长测。第三阶段新增dav1d包、公共MXWF迁移、Core公共工厂接入及测试后另建本阶段身份，不沿用阶段二通过。

## 实现与边界

- dav1d1.5.4 commit `54706fc6bc0cdecab7e9593974a4039cc038fca7`，Emscripten4.0.15，Meson1.7.2，Ninja1.11.1.3；工具/cache/下载/构建均在项目内。
- AV1 Main8-bit、非单色4:2:0、单空间/时间层；完整上游8-bit解码及全部inloop滤镜，strict compliance。公共codec/av1C、OBU header/extension/LEB长度/包边界先验证。SAB/SIMD/Threads只在选定WASM后探测；不按浏览器名称选择。
- 通用MXWF ABI160bytes和VideoFrame交接迁入`decoder-wasm`公共入口，libvpx原入口兼容重导出。AV1不依赖libvpx解码实现。
- dav1d输入成功转交所有权，EAGAIN先drain再重试；无进展中止。输出取自己的`Dav1dPicture.m`64位PTS/duration；EOS逐张drain，Seek reset释放全部引用并重送av1C configOBUs。
- 固定256MiB线性内存，单帧像素上限16Mi，最多16张/总64MiB尚未释放MXWF输出。实际无host imports的single/SIMD可独立实例化；threaded实际编译但缺14项host imports/glue，未列入运行时manifest。不能用pthread stub假冒线程支持。
- 普通播放Native、实际支持的WebCodecs帧路径优先；通过公共注册工厂进入共同Core候选控制器。默认Core与Worker均保留审查门禁。只有独立本地验收Worker及内部依赖注入接受restricted，公共MXPlayer无禁用审查选项。
- 10-bit及film grain真实样本原生负面测试通过，当前不支持声明；film grain序列被显式拒绝，不能静默去grain。色彩metadata与HDR保真仍需独立结论，不能从I420输出推断HDR保真。

## 构建身份与可复现性

| 变体 | bytes | SHA-256 | 当前实例化 |
|---|---:|---|---|
| single |425978|`dd0284db79c8bdd0dad7f27a747247c5347f4bdd7898467e3ce63a1f7d10728a`|成功，zero imports|
| SIMD |469035|`d2fe4d465dc2a21b85dde67a3b9b50b930e588d1e45231105eb1df04b47bd50b`|成功，zero imports|
| threaded |440007|`3bef7bf9647c8cb1db03c2a709508e9d5cb13c0b2fdefab0530b71304d04dbe0`|失败，14 imports；运行时排除|

源码不修改上游工具checkout；构建脚本复制源码，在Emscripten且未定义`__EMSCRIPTEN_PTHREADS__`时把Meson线程依赖设为空声明，使用libc单线程pthread接口，`n_threads=1`不创建Worker线程。其他情况保留上游线程依赖。完整patch前后hash、wrapperhash、参数及link命令保存在`packages/decoder-wasm-dav1d/wasm/build-identity.json`，实际imports/exports/初始化结果在`initial-inspection.json`。

独立目录重建single/SIMD产生完全相同SHA；记录在`packages/decoder-wasm-dav1d/.cache/repro-attempt2/build-identity.json`及`.release-tmp/chrome-windows/dav1d-repro-attempt2.log`。这是同本机独立构建目录重复，尚非独立机器clean-room/法律审查资格。全部二进制不进入npm产物allowlist。

## 已完成验证

- AV1包34测试/5文件通过：完整codec/av1C一致性、OBU边界、懒声明、实际MP4/Matroska single/SIMD逐帧时间戳及duration、各20次reset、>2^32us PTS、默认审查零下载、原生odd/队列上限/释放、真实10-bit/grain拒绝。
- Core172测试通过；完整全仓类型检查和构建通过。后续新增Chrome工装的独立严格类型检查通过。
- 实际FFmpeg9.0.2工具从项目内新下载的完整114768076bytes archive解出，SHA `60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba`与上游匹配。旧zip/7z截断失败文件仍保留。新素材包含真实AV1压缩源remux的MP4/WebM/40秒连续Opus，以及libaom编码的641×359、10-bit、film grain。每份保存原命令、工具/source/filehash和ffprobe结果；播放器没有循环Seek。

## 保留失败

- 首轮34项之前的19项单测16通过/3失败：1个codec大小写预期问题；2个以`[0]`假定dav1d必须报损坏的工装断言失败。真实媒体输出/时间戳/reset已通过。补显式OBU边界校验与正确codec规范化后30项全通过，新增原生限制后34项全通过；首轮没有改判为通过。
- 最初pnpm完整install在store目录不一致时要求重建modules，已停止该任务进程，未重建已有依赖。随后offline lockfile-only缺缓存metadata失败；online lockfile-only完成，新增包仅在项目内建立工作区依赖junction，现有安装未替换。
- GitHub releases API403与Node异常退出保留；固定Gyan URL新cache query获得完整HTTP200、校验成功。旧失败下载没有覆盖。

## 剩余门禁

- 实际Chrome完整可见平面参考、Core原子回退/epoch/Seek/源替换/EOS、真实AAC/Opus/AudioWorklet连续播放及两隔离环境。
- 包/发布边界、WASM审计、自动测试计数、API/README/CHANGELOG与浏览器范围。
- 三阶段最终共同源码冻结，适用回归与原六组各1800秒有效AI长测。新720p完整组合、持续1.25倍速目标仍失败，不能把整体目标标记完成。

Firefox/物理Safari/移动端/物理屏幕与扬声器仍独立pending。技术通过不等于许可证、专利、线程glue及正式发布通过。

## 18:53 新资产色彩修订与复核

首版源码冻结的24项Chrome完整矩阵通过，报告`av1-1794739271699`：非隔离/隔离40秒分别40.030400/39.944800秒、29.902274/29.941319FPS、PCM99.986510%/100.000501%，renderer dropped/invalid/fallback与audio underrun/overflow全部0。该通过只覆盖当时像素及生命周期合同。

随后新增独立色彩metadata门禁，`av1-1794739524115`六组均失败：完整平面SHA差仍为0，但原输出primaries/transfer为空，MP4/WebM矩阵亦为空；Chrome软件参考为BT709。该原失败完整保留，不改判。色彩处理按码流已知元数据→可表达容器提示→明确未指定SDR的BT709默认值，已知不支持色彩/HDR则拒绝，不伪装保真。HDR、宽色域、10-bit、film grain仍不宣称支持；range遵从码流。

新cache/version为`dav1d-v1.5.4-mxwf1-main8-v2`，新文件名`dav1d-av1-v2-{variant}.wasm`；旧文件/identity/inspection全部保留。

| v2变体 | bytes | SHA-256 |
|---|---:|---|
|single|426109|`74048b16ee1d7be7dbaeb1a0280054d9e9cae1e131d3c83b71186939cd71b861`|
|SIMD|469166|`878e7ce8ab194f6a2faadcc758a92e7d26b62af8fbf63672823335230d39286e`|
|threaded, 排除|440094|`de8c791671ad5286873b5c09c034df9594a7fc2d89956acf1bf8244e1a7497ce`|

实际v2 single/SIMD zero imports及create/destroy通过；threaded仍14项host imports失败、运行时排除。独立目录`.cache/repro-v2-attempt1`重建的single/SIMD SHA完全一致，wrapper SHA`75e0657e0c503d8385a1ed239fb1f931a03caabb4a848c8e8b3d2da122941210`；配置/编译命令在`build-identity-v2.json`。v2色彩/像素专项`av1-1794739805999`六组通过，MP4/WebM各90帧、odd各30帧，像素和VideoColorSpace labels均零差，源码首尾一致。

AV1包现40测试/8文件通过，含实际asset hash拒绝SIMD→single及验证缓存、Worker转移/旧epoch关闭、色彩提示与有效High tier验证。正在重跑v2完整24项SDK矩阵；最后共同源码/包文档冻结尚未开始，不能把首版24通过与v2六组拼成同一次最终通过。

## 18:57 第三阶段适用技术验收完成

v2完整24项Chrome矩阵`av1-1794739896533`全部通过，源码首尾均`eebc5582d536da648a1f3065ff7116c124020a3d3a0a16f6af0c5f64f9a21493`。同一完整矩阵覆盖逐帧像素和颜色、MP4/WebM/odd、SDK初始化原子回退、连续Seek/源替换/EOS、带/不带音轨、Native/WebCodecs优先与restricted零下载门禁，没有拼接不同修订。

两种环境连续AV1+Opus测量如下：

| 指标 | 非隔离 | 隔离 |
|---|---:|---:|
|连续有效wall秒数|40.025300|40.044090|
|真实提交FPS|29.906084|29.892051|
|真实PCM率|99.999250%|99.952328%|
|renderer dropped/invalid/fallback|0/0/0|0/0/0|
|audio underrun/overflow|0/0|0/0|

这只证明320×180、30FPS、40秒及另行odd1秒样本，不承诺720p、任意AV1或长期性能。技术完成、已测小尺寸性能达标；公开发布仍restricted，法律审查/独立机器重建/线程glue/未测色彩范围分别pending。

全仓strict类型检查/build、933单测/132文件、35质量合同、28release合同、21包产物验证及v2三资产audit通过。随后只增加可运行的独立fixture生成脚本和文档；三阶段共同最终源码仍需统一冻结、复核适用门禁及原六组1800秒有效AI长测。新AI组合/持续倍速性能失败不变。
