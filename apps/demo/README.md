# MX-Player-Max Demo

## 本地使用真实 AI

在项目根目录执行：

```powershell
& scripts/quality/windows-chrome.ps1 -TaskCommand @('pnpm', '--filter', '@mx-player-max/demo...', 'build')
& scripts/quality/windows-chrome.ps1 -TaskCommand @('pnpm', '--filter', '@mx-player-max/demo', 'preview', '--host', '127.0.0.1', '--port', '4173')
```

访问 `http://127.0.0.1:4173/`，选择本地视频，再把渲染模式切为「WebGPU 自定义管线」，在设置面板分别操作超分和插帧。模型通过 `/models/weights/...` 的显式路径服务，不需要复制进 `public/`。首次加载和校准需要等待；观察两个开关的有效状态与 FPS。720p 超分 x2、720p30 插帧 60、360p 组合的实际测量、长跑状态与限制以 [AI 验收报告](../../docs/development/ai-usability-acceptance-2026-11-14.md) 为准。

RIFE 默认启用保守色差切镜头保护；保留前一源帧的请求不计为真实插帧。SDK 可配置 `aiPostProcess.sceneCutProtection: 'off'`，关闭保护并继续使用完整 RIFE。检测的处理次数和读回成本位于 `playback.ai.diagnostics.sceneCut`；灰度切换与全画面闪光仍有检测边界。

演示站 WebGPU 模式显式使用 `auto` 插帧、完整 x2 超分、80% AI 帧预算，并保持用户请求的真实模型（`allowDegradation=false`）。超预算会显示提示及实际FPS，用户可分别关闭阶段；GPU/模型故障仍可靠回退。解码器使用能力验证后的 `no-preference` 配置及12帧有界队列。SDK 默认仍为60%预算及自动降级；启用自动降级时会改变实际阶段并明确报告，不把降级后的单项记作组合通过。

Docker 的两个端口通过相同 allowlist 读取 `/opt/mxp-models`，启动时把仓库内 `packages/postprocess/assets/weights` 只读挂载到该目录。权重不嵌入公开镜像，宿主必须自行完成对应许可证审查。本文任务只验证本地 Windows 生产预览；Docker 运行会写 Docker 的外部存储，未在本次目录隔离要求下执行。GitHub Pages 不含模型且禁用模型根目录，不能用于此次完整 AI 演示。

后台测试命令、媒体来源和 headless/静音边界同样见验收报告。SDK 使用方式见 [真实 AI API](../../docs/api/ai-postprocess.md)。

真实电影短测另使用项目内的原始 Sintel 双声道 H.264/AAC 预告片，854×480、24 FPS；`auto` 插帧目标48 FPS。原始 Big Buck Bunny 预告片为5.1 AAC，目前自定义音频只支持单声道/双声道，需切回原生路径；原生路径没有 AI。下载来源与 SHA-256 保存在 `tests/media/generated/ai/*-source.json`。

Phase 12 开发预览站与播放诊断 workbench。首屏明确标示「正在开发中」，能力条区分「可预览」与「开发中」，接入示例说明 API 仍可能调整。页面直接挂载官方 React 适配器和可选 UI，支持 HTTPS/HTTP URL、本地媒体（点击或拖入播放区）、外挂 SRT/ASS/SSA、播放意图切换与宿主剧场模式。Probe、Decision、Runtime 和 Subtitles 面板只消费 React handle 暴露的 SDK 公共 getter/event，不读取 Core 或 Strategy 私有状态。Demo 不实现自己的播放器控制逻辑，也不是 SDK/UI 的运行时依赖。

页面的布局、排版尺度与折叠组件形态对齐 MX-Player-Pro 的落地页结构（顶栏导航、开发预览文案、播放区、URL 表单、能力条、
为什么选择、接入示例、工作原理、诊断、FAQ、页脚），品牌、文案、代码示例与图标都是 Max 自己的，不引入
Pro 的实现文件或品牌资源。依据见 `docs/decisions/ADR-0006-demo-and-player-visual-alignment.md`。
主题切换写入 `<html data-theme>` 并同步传给播放器 UI，选择持久化在 `localStorage`。

```bash
pnpm --filter @mx-player-max/demo dev
```

Vite 会输出本地访问地址。生产构建：

```bash
pnpm --filter @mx-player-max/demo typecheck
pnpm --filter @mx-player-max/demo build
```

Docker：

```bash
docker compose up --build
```

访问 `http://localhost:4173`。Nginx 注入 COOP/COEP/CORP，用于跨源隔离能力验证；诊断面板会把未知或尚未完成实际探测的能力显示为 pending verification，不把它们声明为 supported。

默认 `webm-vp8-p0-8bit-opus.webm` 是仓库合成的 VP8 + Opus 语料样本（`tests/media/manifest.json` 记录），
原生与 WebCodecs 两条路径都能播放；`flower.webm`（VP8 + Vorbis，CC0）仍保留用于 Range 契约测试。
非空 poster 与媒体来源、SHA-256 和许可记录在 `public/ASSET-PROVENANCE.md`。

## GitHub Pages

公开静态 Demo 位于 <https://maishan-inc.github.io/MX-Player-Max/>。仓库维护者在 GitHub Actions
中手动运行 `.github/workflows/deploy-demo.yml`，输入展示版本并选择是否部署；首次部署前需在
Settings > Pages 中选择 GitHub Actions。页面 Artifact 还在 `/sdk/` 提供 manifest-approved
Browser JS/CSS，但不包含 restricted WASM 或 AI 模型。

本地构建与子路径 smoke：

```bash
pnpm build:pages
pnpm test:pages
```

GitHub Pages 不提供 COOP/COEP、CSP、CORP 或 Docker 的隔离/非隔离双端点，不能验证 WASM Threads
或替代 Nginx runtime smoke。远程媒体仍由浏览器直接访问，必须支持 HTTPS、CORS 和 Range。

Playwright fixture 与 workbench 截图只构成自动化证据。真实 Chrome/Firefox 最新两个稳定大版本及 macOS Safari 的验证状态将在 Phase 12 验收记录中单独维护。
