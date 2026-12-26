# Medhelp-bioplatform 第三方许可与署名

本文记录当前网页使用的第三方内容。桌面运行库信息沿用已有 0.1.0 版本的记录，旧版本的工具清单以其随附许可页为准。项目自身的授权见根目录 [LICENSE](LICENSE)。下列软件、字体、图标、示例和素材各自保留原作者的版权和许可。项目的 MIT 许可不改变这些条款。

## 查找许可原文

- 网页版构建后，打开 `dist/app/licenses/index.html`。每个工具的主许可在 `dist/app/licenses/<工具编号>/LICENSE`，部分目录另有 `NOTICE`、字体许可和第三方说明。
- 在 macOS 上，右键应用并选择“显示包内容”。下文用 `Resources/` 表示 `Medhelp-bioplatform.app/Contents/Resources/`。网页许可页位于 `Resources/web/licenses/index.html`，桌面运行库的许可另存于 `Resources/licenses/`。
- [正式工具清单](app/shared/installed.json) 对应 13 个入口。[源码锁定清单](sources.lock.json) 记录其中 12 项的上游提交和校验值。可对照 `reference/` 内的原始文件、[快照校验脚本](scripts/unpack.py) 和[许可收集代码](app/licenses.mjs)。Mol* 单独使用 npm 包。

## 13 个工具

工具名链接到实际采用的上游提交或发行包。版本列中的短编号是 Git 提交号。表中许可范围为工具主体代码，版权署名取自随附的许可文件。

| 工具及编号 | 版本或提交 | 许可 | 上游版权署名 |
| --- | --- | --- | --- |
| [Pixelogy](https://github.com/jameshyojaelee/Pixelogy/tree/1888ad49a346f1ef4cba34f918044bb54cb1f034) · `pixelogy` | 0.2.0 · `1888ad49a346` | MIT | 2026 Pixelogy Contributors |
| [FlowCyto](https://github.com/jameshyojaelee/FlowCyto/tree/41c1af5e0e631990e9c509af15fcd6ef92ff6576) · `flowcyto` | 0.1.13 · `41c1af5e0e63` | MIT | 2026 FlowCyto Contributors |
| [CytoCount](https://github.com/jameshyojaelee/CytoCount/tree/67d2057cd83bc664213ce4699915ef35d7690fce) · `cytocount` | README 标注 2.7.0 · `67d2057cd83b` | MIT | 2026 James Hyojae Lee |
| [SciDigitizer](https://github.com/quchongbing/SciDigitizer/tree/9706ff9547da340a651921ebb6bf587763342171) · `scidigitizer` | 0.21.1 · `9706ff9547da` | MIT | 2026 Chongbing Qu（瞿崇兵） |
| [SigCurve](https://github.com/jameshyojaelee/SigCurve/tree/0f4dab03dbdf8ae96a03c2816023259be958ae47) · `sigcurve` | 0.3.2 · `0f4dab03dbdf` | MIT | 2026 SigCurve Contributors |
| [pStash](https://github.com/jameshyojaelee/pStash/tree/799189b529b2cb3503add7020b21433853e8f0b4) · `pstash` | 0.2.1 · `799189b529b2` | MIT | 2026 pStash Contributors |
| [BondSmith](https://github.com/jameshyojaelee/BondSmith/tree/734133526e547afbaa931be2563aaffbeaa64fd5) · `bondsmith` | 0.4.0 · `734133526e54` | MIT | 2026 Bio for Humanity / BondSmith Contributors |
| [FigSmith](https://github.com/jameshyojaelee/FigSmith/tree/ba76044ea7c29ef0e4e9853cde22fe1faf2756e2) · `figsmith` | 0.2.1 · `ba76044ea7c2` | MIT | 2026 James Lee (Bio for Humanity) |
| [GelFigure](https://github.com/poplarity/GelFigure/tree/3dbd7416545cfc80dde09b07b02f879e3286362b) · `gelfigure` | 0.6.19 · `3dbd7416545c` | MIT | 2026 poplarity and GelFigure contributors |
| [BlotFigure](https://github.com/poplarity/BlotFigure/tree/4296a027bf9bd16953fe3314841a0a8b4049d346) · `blotfigure` | 0.16.0 · `4296a027bf9b` | MIT | 2026 poplarity and BlotFigure contributors |
| [Mol*](https://www.npmjs.com/package/molstar/v/5.14.0) · `molstar` | 5.14.0 | MIT | 2017 – now, Mol* contributors |
| [Cytoscape Web](https://github.com/cytoscape/cytoscape-web/tree/df1e060285adcb8a0460eefba2c96d4c2b608905) · `cytoscape` | 1.1.1 · `df1e060285ad` | MIT | 2024 – 2026 The Cytoscape Consortium |
| [BioSketcher](https://github.com/stephenturner/biosketcher/tree/5b08c97ab6eeaad75c035c25ac47b33a567dd7eb) · `biosketcher` | `5b08c97ab6ee` | MIT | 2026 BioSketcher contributors |

CytoCount 使用[附 MIT 许可的快照](https://github.com/jameshyojaelee/CytoCount/blob/67d2057cd83bc664213ce4699915ef35d7690fce/LICENSE)，位于 `reference/cytocount/`。Mol* 的[源仓库](https://github.com/molstar/molstar)和本机 `vendor/packages/molstar/node_modules/molstar/` 可供核对，[接入代码](app/molstar/plugin.mjs) 固定版本。

**修改说明**　本项目在生成网页时加入中文界面、工具切换、页面状态读取和助手操作，部分工具还加入本机资源加载及跨工具传送。相关代码位于 `app/<工具编号>/`。复制或分发这些内容时，请保留上游版权、许可正文、适用的声明及修改记录。可查阅 [MIT 原文](https://opensource.org/license/mit)和 [Apache License 2.0 第 4 节](https://www.apache.org/licenses/LICENSE-2.0#redistribution)。

## 图标、素材和字体

### 组图中的医学科研绘图素材库

Copyright (c) 2026 Medical Illustration Asset Library contributors.

来源为[医学科研绘图素材库](https://github.com/jerryyao46-ux/medical-research-illustration-library) 2026.10.20-ccby。该库有权授权的原创内容及编排采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。第三方图像逐项沿用原许可。

[筛选代码](app/figsmith/library.mjs) 仅读取发行清单中 `library=medical`、`redistribution_status=allow`、`public_bundle_candidate=true` 的指定原始素材目录记录。还会检查标识符、路径、文件格式和许可。只选 SVG、PNG、JPG、JPEG 和 WebP。三维文件、待复核条目及受限条目均不进入该组图素材包。

[桌面构建](app/desktop/library.mjs) 校验原文件的 SHA-256，按内容去重，逐项无损压缩，并精简索引字段。0.1.0 桌面包共有 **14,196 条记录、14,150 份不同内容**。计数按记录划分如下。

| CC0 1.0 | CC BY 3.0 | CC BY 4.0 | MIT | BSD-3-Clause |
| ---: | ---: | ---: | ---: | ---: |
| 8,128 | 1,380 | 4,646 | 39 | 3 |

- 桌面包 `Resources/web/licenses/figsmith-medical/` 内有 `LICENSE`、`LICENSE_SCOPE.md`、`ATTRIBUTION.md`、`licenses/notices/` 和 `licenses/assets_redistribution_manifest.jsonl`。原始发行清单位于 `reference/medical-illustration-library/licenses/`。
- 分享插图时，请按使用的素材 ID 核对作者、来源链接、许可链接、署名文本、修改记录和具体义务。保留原作者署名及已有修改说明，补充自己的修改。仅注明素材库名称不足以代替原作者署名。[导入代码](app/figsmith/medical.ts) 会记录 SVG 清理、格式转换等操作。
- FigSmith 自带图标包另有来源和许可，详见 `licenses/figsmith/THIRD_PARTY_NOTICES.md`。上表只统计扩展的医学素材库。

### BioSketcher 自带图标

BioSketcher 的 `library/index.json` 逐项列出作者和许可。0.1.0 包中的 5,546 个图标包括 2,350 个 CC0、1,753 个 CC BY 3.0、765 个 CC BY 4.0、1 个 CC BY-SA 3.0、255 个 CC BY-SA 4.0、419 个 MIT 和 3 个 BSD 图标。它们独立于组图素材库。

使用“署名”页核对画布中的实际图标，保留相应署名和许可。改编并分享带有相同方式共享条件的图标时，请核对对应版本的 [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) 或 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。来源、上游优化说明及 Fabric.js、jsPDF、svg2pdf.js、JSZip、PptxGenJS 等依赖见 [BioSketcher 第三方说明](https://github.com/stephenturner/biosketcher/blob/5b08c97ab6eeaad75c035c25ac47b33a567dd7eb/THIRD_PARTY.md)和本地 `licenses/biosketcher/`。

### 字体、PDF 和其他网页组件

以下路径以 `dist/app/` 或桌面包 `Resources/web/` 为起点。

- `licenses/bondsmith/assets-fonts-*-LICENSE.txt` 和 `licenses/figsmith/assets-fonts-*-OFL.txt` 收录 Arimo、Inter、JetBrains Mono、Liberation Sans、STIX 等字体的许可。请核对 [SIL Open Font License 1.1](https://openfontlicense.org/) 中的独立销售限制和保留字体名。
- `licenses/sigcurve/THIRD_PARTY_NOTICES.md`、`licenses/figsmith/THIRD_PARTY_NOTICES.md` 和 `licenses/pixelogy/NOTICE` 记录上游字体、依赖、代码来源等信息。上游说明也可能涵盖其原生桌面版或可选组件。应结合本次实际打包内容核对。
- SciDigitizer 的 PDF 运行库位于 `scidigitizer/experiments/pdf-vector/pdf-runtime/`。该目录保留 [PDF.js](https://github.com/mozilla/pdf.js) 6.5.438 的 Apache-2.0 许可，`cmaps/`、`iccs/`、`standard_fonts/` 和 `wasm/` 下另有各组件的许可文件。

## 桌面外框、Pi 和 MCP

以下版本取自 0.1.0 本机 Apple Silicon 应用。[桌面打包脚本](app/desktop/build.mjs) 生成 `Resources/release.json`，记录页面、Electron 发行包和素材统计。[模块收集脚本](app/desktop/runtime.mjs) 根据实际进入打包输出的代码生成 `Resources/licenses/modules/packages.json`，相邻文件为各包许可文本。上游包仅声明 MIT 和作者、缺少单独许可文件时，脚本按包的作者字段和 MIT 正文生成说明。

| 组件 | 版本与许可 | 许可位置 |
| --- | --- | --- |
| [Electron](https://github.com/electron/electron) 与 Chromium | Electron 42.11.18，MIT。Chromium 组件各有许可 | `Resources/licenses/Electron-LICENSE`、`Resources/licenses/LICENSES.chromium.html` |
| [Node.js](https://github.com/nodejs/node) | 本机打包版本 24.14.1，主体 MIT，内含第三方声明 | `Resources/licenses/Node-LICENSE` |
| [Pi](https://github.com/earendil-works/pi) | `@earendil-works/pi-agent-core`、`pi-ai`、`pi-telemetry` 均为 0.84.3，MIT | `Resources/licenses/modules/@earendil-works-*` |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | `@modelcontextprotocol/sdk` 1.32.3，MIT | `Resources/licenses/modules/@modelcontextprotocol-sdk-*` |
| 模型接口客户端 | [openai](https://github.com/openai/openai-node) 6.40.0，Apache-2.0。[Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript) 0.91.1，MIT | `Resources/licenses/modules/` |

桌面模块清单共 17 项，另含 Ajv、ajv-formats、fast-deep-equal、fast-uri、ignore、json-schema-traverse、partial-json、TypeBox、yaml、Zod 和 zod-to-json-schema。许可包括 MIT、ISC、BSD-3-Clause 和 Apache-2.0。此清单只统计上述服务和运行模块。模型服务的访问、费用及数据处理适用各服务提供方的条款。

## 开发依赖

- 根目录 [package.json](package.json) 和 [package-lock.json](package-lock.json) 记录开发依赖和版本。本机构建使用 esbuild 0.27.4（MIT），图像验证使用 sharp 0.34.5（Apache-2.0）。本机的 `@img/sharp-libvips-darwin-arm64` 1.2.4 标有 LGPL-3.0-or-later。可在相应 `node_modules/` 包目录核对。开发与测试依赖的范围和桌面运行模块清单不同。

本文便于定位许可和署名。它没有穷举每个网页的全部间接依赖。对外发布或单独复用文件前，请按实际交付的版本核对随附许可、版权声明、源代码提供条件、素材署名和修改记录。
