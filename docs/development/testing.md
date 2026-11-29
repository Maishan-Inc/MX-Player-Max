# 测试与验收方案

## Windows Google Chrome 独立验收

Windows 当前先验收已安装的 Google Chrome，使用 `channel: chrome` 和独立 profile。
默认使用无界面后台模式，PowerShell 测试入口将进程优先级降为 BelowNormal，避免窗口抢焦点和播放声音。
需要可见实机证据时先设置 `$env:MXP_CHROME_BACKGROUND='0'`；后台模式结果明确标记 `headless: true`，
不作为可见实机交互验收。游戏并行运行时通过 `MXP_CHROME_LOAD_CONTEXT` 记录负载背景，性能数值
仅代表该次并行负载观测；低进程优先级不能保证完全没有 CPU/GPU 资源竞争。
`playwright.chrome.config.ts` 只选择 Chrome 的 UI、媒体、VP8 WASM、VP9 Worker 和性能用例，单 worker
串行执行。响应式视口仍是 Windows Chrome 视口模拟，不是移动设备验收。

本机全部生成数据必须保留在 `F:\Kaifa\MX-Player-Max` 内。先使用下面的 PowerShell 入口，它在
启动 pnpm/Corepack 前就把临时目录、用户 profile、npm/Corepack 缓存、浏览器缓存和下载目录指向
仓库的 `.release-tmp/chrome-windows/`。Node 路径检查还会拒绝越界目录和指向仓库外的 junction；
不要以系统默认 TEMP 启动本机验收。已有 Chrome 可执行文件只作为测试程序使用。

```powershell
& scripts/quality/windows-chrome.ps1 -TaskCommand @('pnpm', 'typecheck')
& scripts/quality/windows-chrome.ps1
& scripts/quality/windows-chrome.ps1 -TaskCommand @('pnpm', 'quality:performance:collect', '--', '--browsers=chrome', '--backend=all')
& scripts/quality/windows-chrome.ps1 -TaskCommand @('pnpm', 'quality:performance:collect', '--', '--browsers=chrome', '--backend=all', '--scenario=long-run-30m')
```

`test:chrome` 默认执行完整功能、VP9 和性能 smoke；`--suite=ui|functional|vp9|performance` 可单独执行。
Chrome 可见模式截图使用独立 `chrome-stable` 基线，后台模式使用 `chrome-background` 基线，避免
后台滚动条和合成差异误报；首次建立或更新基线后必须检查画面并重新严格比较。
长跑需要先按媒体 manifest 在 `tests/media/generated/` 生成 1810 秒样本，四个 Native/Custom ×
隔离/非隔离记录约需两小时。Chrome collector 用浏览器 CDP 的进程 CPU 累计计数进行独立采样，
保留计数方法及样本数；短生命周期进程只计到最后一次观测，不把它写成精确的系统总 CPU。
物理首音与物理音画漂移仍需独立音视频输出测量，不由 PCM 消费、提交偏差或 CPU 计数替代。
长跑完成、已测阈值通过和完整发布验收通过是独立结论；缺失指标继续使严格门禁失败。

大样本还需验证解封装输出覆盖声明时长的真实尾部，避免 Native 可播放但 Custom 将探测扫描预算误当
总播放长度。SeekHead/Cues 越界、目标类型错误、延迟读取时损坏尾部、前后 seek 及无索引扫描预算
由 `packages/demux/tests/container-webm-streaming.test.ts` 独立回归；不能缩小长跑样本来绕过此边界。

设置 `MXP_WEBGPU_CHANNEL=chrome` 后，现有 `quality:webgpu`、`quality:webgpu:numerics`、
`quality:webgpu:oracle`、`quality:webgpu:rife` 使用已安装 Chrome 和当前 GPU 执行数值正确性门禁，
记录真实 adapter 信息。数值门禁不代替 AI 实时性能或长跑记录；默认 Chromium 的软件 adapter
模式仍独立保留。

`scripts/quality/webgpu-ai-calibration.mjs` 使用完整 Practical-RIFE 4.25 验证跨硬切时的校准输出与关闭保护的输出逐像素一致，检查十个模型周期、输出归还及播放计数/保护统计隔离。通过 `windows-chrome.ps1` 执行，并设置 `MXP_WEBGPU_CHANNEL=chrome`。该 64×64 GPU 合同不替代真实视频性能或六组长跑；结果使用独立文件名及源码/模型哈希。

2026-11-15的c917d284已通过真实视频/电影及六组各1800秒有效AI长跑。最终 [AI验收报告](ai-usability-acceptance-2026-11-14.md)提供相同源码/模型的813单元、25质量脚本、16 Chrome AI和GPU门禁证据、36份视频报告/13份日志/8个媒体文件哈希以及测试进程退出记录。18组性能边界中12组失败原样保留；本次Windows当前Chrome通过不代替latest-two-stable、物理音画或Docker最终发布门禁。

## 仅使用本地工具

禁止下载的环境直接使用已有 `node_modules` 和 Playwright 浏览器缓存，不执行 install/dlx 或浏览器安装命令。
缺少 Firefox/WebKit 时，只执行已安装浏览器对应的 project，并明确保留缺失矩阵为 pending。
例如 Chromium 功能回归与性能回归分开串行运行，避免 GPU/音频竞争：

```sh
pnpm exec playwright test --project=chromium-desktop --project=chromium-mobile --project=media-chromium --no-deps --workers=1
pnpm exec playwright test --project=performance-chromium --no-deps --workers=1
pnpm quality:performance:collect -- --browsers=chromium --backend=all
```

本地采集记录与发布级证据分开；参见 `tests/performance/README.md` 和 `release.md`。
`release:readiness` 会拒绝缺失或过期的实机/长跑/Docker 证据，普通 schema 检查不会替代最终验收。

## 1. 证据层级

| 层级 | 环境 | 可证明 | 不可冒充 |
|---|---|---|---|
| 单元/契约 | Node + Vitest | 纯逻辑、包 API、epoch、资源预算 | DOM 布局或浏览器媒体行为 |
| 模拟 DOM | happy-dom/fake video/canvas/clock | UI 事件、ARIA、焦点、cleanup、SDK 映射 | 真实 CSS engine、Codec、PiP/fullscreen |
| 浏览器自动化 | Playwright Chromium/Firefox/WebKit | 真实浏览器进程中的 DOM/CSS/交互与截图 | latest-two-stable Chrome/Firefox 或 macOS Safari 设备验证 |
| 真实浏览器 | 指定版本和设备的 Chrome/Firefox/macOS Safari | 实际媒体、Codec、GPU、PiP/fullscreen、字体/DPR | 其他未运行平台 |

Playwright WebKit 不是 macOS Safari 的等价证据。fake SDK fixture 的截图也不能证明真实解码后端通过。

## 2. 发布门禁

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm test:browser
pnpm quality:media
pnpm quality:performance
pnpm quality:audit
pnpm quality:browsers
pnpm quality:acceptance-drift
pnpm test:quality
pnpm test:release
pnpm verify:packages
git diff --check
```

任何代码或文档修正后都要重新运行受影响命令。当前 test count 只读取
`docs/development/evidence/current-test-counts.json`；`pnpm test` 自动比较，数量变化使用
`pnpm test:update-counts` 显式更新。最终验收记录构建结果、样本/SDK hash、环境元数据和 pending 项。

## 3. Phase 9 UI 覆盖

- Native/Custom playback snapshot 一致性、状态、played/buffered、未知 duration、音量/静音/倍速。
- pointer/keyboard/连续 seek、seeking feedback、preview delay/abort/budget/epoch/null fallback。
- overlay 互斥、Escape、外部点击、focus entry/contain/restore、auto-hide locks。
- 字幕关闭/选择、全部 Phase 8 样式、拖拽安全区、限频、持久化集成。
- 重复 attach、重新挂载、换源、destroy、迟到 promise/event 和资源清理。
- PiP/fullscreen/preview capability degradation、next callback、safe error summary。
- ARIA、tooltip、focus-visible、shortcuts suppression、reduced motion 和 760/420 responsive rules。
- React/Vue mount/update/reload/expose/unmount 与 SSR-safe import。

## 4. Playwright 截图

UI 配置包含 Chromium 1440x900、Chromium mobile 390x844、Firefox 和 WebKit。媒体工程另含
`media-chromium`、`media-firefox`、`media-webkit-automation`，性能工程含 Chromium/Firefox；
WebKit 媒体结果始终标记 automation-only。Chromium desktop/mobile 提交稳定 UI baseline。

默认 `pnpm test:browser` 先并发运行 UI 与媒体项目，再依次运行 `performance-chromium` 和
`performance-firefox`。性能项目通过 Playwright project dependencies 隔离，避免同时启动的浏览器、
媒体解码和计时器负载污染首帧、首字幕与 seek 指标。`fullyParallel: false` 只约束项目内测试，不能
替代这层跨项目调度；不得通过放宽性能阈值或添加 retry 掩盖资源竞争。

媒体回归按实测能力断言，不按浏览器名称跳过。HEVC 只在原生元素能解出该文件的视频时要求真实画面，自定义路径仍应拒绝。VP9 的 8-bit 和 10-bit 分别探测。AV1 除配置探测外，还用独立于 SDK 的已知关键帧和后继帧验证 WebCodecs 能输出 320×180 画面；语料请求或哈希出错属于测试失败。渲染切换在独立测试页面启动，不依赖演示站首页。

Pages 子路径测试读取首页构建标识，而不是开发状态徽章。复现手动部署时，构建与测试须使用同一个 `VITE_APP_VERSION`。

截图验收必须用视觉检查确认：

- media/poster 像素非空；
- 控件 bounding boxes 不重叠；
- tooltip/preview 不越界；
- 文本不溢出；
- mobile 隐藏音量 slider 与 theater；
- focus 与 reduced-motion 状态可见且稳定。

更新 snapshot 不能用于掩盖布局回归，必须先修源 CSS/DOM。样式本身被有意改动时（例如 `ADR-0006`
的单色 chrome）才重新生成 baseline，并在提交里说明改动来源。

UI baseline 按平台提交，文件名形如 `desktop-workbench-chromium-desktop-win32.png`。字体栅格化和
合成结果在不同操作系统上不同，同一张 PNG 不能跨平台复用。因此像素比对只在存在当前平台 baseline 时
执行：

- 已提交当前平台 baseline：严格比对，超出 `maxDiffPixelRatio` 直接失败。
- 未提交当前平台 baseline（例如 Linux CI 目前没有 baseline）：记录 `ui-baseline-missing`
  annotation 并跳过像素比对，不把「缺少基线」报成布局回归；同一测试中的布局、可见性、Range 与
  a11y 断言仍然全部执行。
- 需要为新平台生成首个 baseline：在该平台运行 `pnpm test:browser --update-snapshots`，人工按上面
  的视觉检查项确认后提交生成的 PNG。

## 5. 真实浏览器回归

桌面 Chrome/Chromium、Firefox、macOS Safari 最新两个稳定大版本分别执行：

- Native MP4/WebM 与实际 Custom 支持样本；
- 本地 File 和 HTTPS CORS/Range URL；
- video/canvas surface、非空媒体画面和 resize/DPR；
- play/pause/seek/buffer/ended/error/换源；
- PiP/fullscreen 能力变化与降级；
- SRT/ASS 轨道、字体 fallback、位置拖拽与持久化；
- preview CORS 成功/失败与 seek 独立性；
- keyboard/focus/auto-hide/responsive；
- close 后 listener、Object URL、media/canvas 资源清理。

记录浏览器完整版本、OS、GPU、页面是否 cross-origin isolated、媒体样本 SHA-256 和结果。未实际运行的行保持 pending。
结构化记录位于 `tests/browser/evidence/real-browser-matrix.json`，`pnpm quality:browsers` 禁止 pending
行填入模拟版本，也禁止把 Playwright/Headless/Simulated 名称写成实机版本。

## 6. 性能与媒体样本

样本 source of truth 为 `tests/media/manifest.json`；小样本提交，30 分钟样本从已提交 seed 确定性
生成，不依赖 Git LFS 或网络。`pnpm quality:media` 验证许可证、SHA-256 和 FFprobe 元数据。

性能 JSON schema、阈值和记录位于 `tests/performance/`。必须记录首帧、首音、首字幕、seek latency、
bufferedAhead、dropped frames、音画漂移、CPU、内存和功耗代理；浏览器 API 不提供的指标使用
`null + reason`，不得推断。隔离与非隔离是独立记录。短 smoke 只验证 collector；只有
`runDurationMs >= 1800000` 且必需指标为实测数值的完整记录可关闭 30 分钟漂移/内存门禁。
先按 manifest 生成 ignored 长片，再执行
`pnpm quality:performance:collect -- --scenario=long-run-30m`；collector 必须从生成文件计算 SHA-256，
不得沿用 seed hash。`pnpm test:quality` 用负例验证缺字段和 seed-hash 长跑证据会被拒绝。

## 7. 安全与分发证据

- `pnpm quality:audit` 校验 AI source/MXAI/WASM bytes、SHA-256、许可证和 review status；Phase 10.2
  三个 libvpx VP8 WASM 均为 `approved`，`single`/`simd` 必须进入发布白名单，`threaded` 必须以
  `threaded-host-glue-unavailable` 保持技术性排除。
- 字幕 Overlay 只用 `textContent`，远程 URL 限 HTTP(S)，媒体响应不能作为 HTML/JS/SVG 执行；
  公共事件不得包含 URL query、本地路径或原始 platform cause。
- Docker 80 端口是 COOP/COEP 隔离模式，8080 是非隔离模式；两者都要求 CSP、CORP、nosniff、
  MIME、Range 和 404。静态测试不能代替 `docker compose build` 与 `docker-smoke.ps1` runtime 证据。
