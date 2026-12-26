# Medhelp-bioplatform · 生物学实验工具集合

**[打开在线体验版 ↗](https://medtilab.github.io/Medhelp-bioplatform/)**　[细胞计数](https://medtilab.github.io/Medhelp-bioplatform/?tool=cytocount) · [曲线取数](https://medtilab.github.io/Medhelp-bioplatform/?tool=scidigitizer) · [凝胶图](https://medtilab.github.io/Medhelp-bioplatform/?tool=gelfigure) · [印迹图](https://medtilab.github.io/Medhelp-bioplatform/?tool=blotfigure)

点开工具就会载入示例，无需安装或上传文件。试试在计数页调整缩放，向右侧助手输入“当前结果”，再导出标注图。建议用电脑浏览器。在线助手只执行本地命令，使用 AI 模型和全部 13 个工具请[安装开发版](#让-agent-帮你安装)。

Medhelp-bioplatform 把 **13 个开源科研工具** 放进同一个中文工作区，在自己的电脑上就能使用。从一张显微照片到一幅论文图，你可以先用 CytoCount 标出并统计细胞，把计数结果送到 SigCurve 做统计分析，再用 FigSmith 把图表和显微照片排在一起。

这些工具由各自的开源团队开发。**我们的工作是给它们接入一个共用的 AI 助手。** 你可以在右侧用中文提出要求，看到结果后接着修改。助手仍在完善中，各工具支持的操作有所不同。

[让 Agent 帮你安装](#让-agent-帮你安装) · [开发指南](#开发指南) · [reference 下载](#reference-下载) · [浏览工具图集](#工具图集) · [查看上游开源仓库](#上游开源仓库) · [参与共建](#一起建设这个工具库) · [开源协议与署名](#开源协议与署名)

[![Medhelp-bioplatform 首页，组图和示意图并排显示](docs/gallery/home.png)](docs/gallery/home.png?raw=1)

## 为什么做这个集合

一个实验室为了数清一张图里的细胞、追踪一条曲线，或排好一组印迹图，可能已经写出了很好用的工具。另一个实验室遇到同样的问题，却未必知道该去哪里找。

我们希望和大家一起，把世界各地生物学实验室开发和使用的开源工具都找出来，介绍清楚它们能解决什么问题，再逐步接入这个集合。让一间实验室积累的经验，成为更多人用得上、也能一起改进的工具。

## 让 Agent 帮你安装

把下面这段话复制给能操作本机终端的 Agent。首次安装需要联网获取上游源码和构建依赖。

~~~text
请在我的电脑上安装并启动 Medhelp-bioplatform 生物学实验工具集合的开发版。
仓库 https://github.com/MedTiLab/Medhelp-bioplatform
请先阅读仓库里的 docs/agent-install.md，按说明检查环境、获取锁定的上游源码、
安装依赖、构建并启动网页版。保留已有项目和数据，不下载额外数据集或医学插图库。
请实际打开首页和一个工具，核对 13 个工具入口，再告诉我访问地址、检查结果和停止方法。
如果某一步失败，请说明具体原因和未完成的部分。
~~~

[Agent 安装指南](docs/agent-install.md) · [在本页查看开发指南](#开发指南) · [单独打开开发文档](docs/development.md)

## 工具图集

点击缩略图打开原图，右键可复制或保存。想横向浏览并一键复制图片，可以在克隆后运行 `node scripts/gallery.mjs`，再用浏览器打开生成的 `.cache/gallery.html`。图集可离线使用。

<table>
  <tr>
    <td align="center" width="33%">
      <a href="docs/gallery/figsmith.png?raw=1"><img src="docs/gallery/figsmith.png" alt="FigSmith · 双面板论文组图" width="480"></a><br>
      <strong>FigSmith</strong><br>双面板论文组图
    </td>
    <td align="center" width="33%">
      <a href="docs/gallery/biosketcher.png?raw=1"><img src="docs/gallery/biosketcher.png" alt="BioSketcher · 细胞结构示意图" width="480"></a><br>
      <strong>BioSketcher</strong><br>细胞结构示意图
    </td>
    <td align="center" width="33%">
      <a href="docs/gallery/sigcurve.png?raw=1"><img src="docs/gallery/sigcurve.png" alt="SigCurve · 剂量反应曲线" width="480"></a><br>
      <strong>SigCurve</strong><br>剂量反应曲线
    </td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="33%">
      <a href="docs/gallery/pixelogy.png?raw=1"><img src="docs/gallery/pixelogy.png" alt="Pixelogy · 多通道图像与强度曲线" width="480"></a><br>
      <strong>Pixelogy</strong><br>多通道图像与强度曲线
    </td>
    <td align="center" width="33%">
      <a href="docs/gallery/flowcyto.png?raw=1"><img src="docs/gallery/flowcyto.png" alt="FlowCyto · 流式散点图与直方图" width="480"></a><br>
      <strong>FlowCyto</strong><br>流式散点图与直方图
    </td>
    <td align="center" width="33%">
      <a href="docs/gallery/cytocount.png?raw=1"><img src="docs/gallery/cytocount.png" alt="CytoCount · 明场计数与标注" width="480"></a><br>
      <strong>CytoCount</strong><br>明场计数与标注
    </td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="33%">
      <a href="docs/gallery/scidigitizer.png?raw=1"><img src="docs/gallery/scidigitizer.png" alt="SciDigitizer · 图表曲线追踪" width="480"></a><br>
      <strong>SciDigitizer</strong><br>图表曲线追踪
    </td>
    <td align="center" width="33%">
      <a href="docs/gallery/gelfigure.png?raw=1"><img src="docs/gallery/gelfigure.png" alt="GelFigure · 凝胶泳道标注" width="480"></a><br>
      <strong>GelFigure</strong><br>凝胶泳道标注
    </td>
    <td align="center" width="33%">
      <a href="docs/gallery/blotfigure.png?raw=1"><img src="docs/gallery/blotfigure.png" alt="BlotFigure · 印迹图分组排版" width="480"></a><br>
      <strong>BlotFigure</strong><br>印迹图分组排版
    </td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="25%">
      <a href="docs/gallery/pstash.png?raw=1"><img src="docs/gallery/pstash.png" alt="pStash · 环形图谱" width="480"></a><br>
      <strong>pStash</strong><br>环形图谱
    </td>
    <td align="center" width="25%">
      <a href="docs/gallery/bondsmith.png?raw=1"><img src="docs/gallery/bondsmith.png" alt="BondSmith · 化学结构图" width="480"></a><br>
      <strong>BondSmith</strong><br>化学结构图
    </td>
    <td align="center" width="25%">
      <a href="docs/gallery/molstar.png?raw=1"><img src="docs/gallery/molstar.png" alt="Mol* · 三维结构与夹角" width="480"></a><br>
      <strong>Mol*</strong><br>三维结构与夹角
    </td>
    <td align="center" width="25%">
      <a href="docs/gallery/cytoscape.png?raw=1"><img src="docs/gallery/cytoscape.png" alt="Cytoscape Web · 网络布局与节点选择" width="480"></a><br>
      <strong>Cytoscape Web</strong><br>网络布局与节点选择
    </td>
  </tr>
</table>

截图来自本地运行的开发版，使用工具内置示例或合成内容。图中的数字仅用于演示。各工具和示例素材的来源见[第三方许可与署名](THIRD_PARTY_NOTICES.md)。

## 试试右侧助手

在 BioSketcher 空白画板上，依次发送下面两句话。

~~~text
打开细胞结构样例
~~~

~~~text
把“Nucleus”改成“细胞核”
~~~

[![在 BioSketcher 中通过助手打开样例并修改细胞核标签](docs/gallery/assistant.png)](docs/gallery/assistant.png?raw=1)

这两步通过本机命令完成。第二步只改了文字，图层仍可编辑。[查看更多操作示例](docs/pi-verification.md)

## 上游开源仓库

感谢以下项目的原作者、维护者和贡献者。点击仓库名可以查看原项目、文档和许可。

| 工具 | 主要用途 | GitHub 仓库 |
| --- | --- | --- |
| FigSmith | 论文组图与排版 | [jameshyojaelee/FigSmith](https://github.com/jameshyojaelee/FigSmith) |
| BioSketcher | 生物示意图绘制 | [stephenturner/biosketcher](https://github.com/stephenturner/biosketcher) |
| Pixelogy | 显微图像分析与测量 | [jameshyojaelee/Pixelogy](https://github.com/jameshyojaelee/Pixelogy) |
| FlowCyto | 流式细胞数据分析 | [jameshyojaelee/FlowCyto](https://github.com/jameshyojaelee/FlowCyto) |
| CytoCount | 细胞计数 | [jameshyojaelee/CytoCount](https://github.com/jameshyojaelee/CytoCount) |
| SciDigitizer | 从论文图表中提取数据点 | [quchongbing/SciDigitizer](https://github.com/quchongbing/SciDigitizer) |
| SigCurve | 统计分析、曲线拟合与绘图 | [jameshyojaelee/SigCurve](https://github.com/jameshyojaelee/SigCurve) |
| pStash | 质粒图谱与测序峰图查看 | [jameshyojaelee/pStash](https://github.com/jameshyojaelee/pStash) |
| BondSmith | 化学结构与反应式绘制 | [jameshyojaelee/BondSmith](https://github.com/jameshyojaelee/BondSmith) |
| Mol* | 蛋白质和核酸三维结构查看 | [molstar/molstar](https://github.com/molstar/molstar) |
| Cytoscape Web | 生物网络可视化 | [cytoscape/cytoscape-web](https://github.com/cytoscape/cytoscape-web) |
| GelFigure | 凝胶图排版 | [poplarity/GelFigure](https://github.com/poplarity/GelFigure) |
| BlotFigure | Western blot 图像整理 | [poplarity/BlotFigure](https://github.com/poplarity/BlotFigure) |

[来源清单](sources.lock.json) 记录了 12 个上游项目的具体版本和校验值。Mol* 使用 [npm 依赖清单](scripts/dependencies/molstar/package.json) 指定的版本。各项目保留原作者的版权和许可。

FigSmith 可选用医学科研绘图素材库（[jerryyao46-ux/medical-research-illustration-library](https://github.com/jerryyao46-ux/medical-research-illustration-library)）。[下载医学插图库的 6 个分卷](#医学插图库下载可选)。仅构建网页时可以跳过。

## 一起建设这个工具库

如果你的实验室开发了开源工具，或者你用过值得推荐的项目，欢迎在 [Issues](https://github.com/MedTiLab/Medhelp-bioplatform/issues) 留下仓库链接，讲讲它帮你解决了什么问题。也欢迎试用、报告问题、改进中文说明，或提交代码。分享示例时，请用公开或合成的内容。

## 开发指南

[环境与克隆](#环境与克隆) · [上游源码](#获取上游源码) · [医学插图库下载](#医学插图库下载可选) · [安装依赖](#安装依赖与编译引擎) · [运行网页版](#运行网页版) · [开发模式](#开发模式) · [项目目录](#项目目录) · [验证](#验证)

本仓库公开平台源码、工具接入代码、构建脚本、测试和示意图。**不包含研究数据集、医学插图库、上游源码快照、编译产物或安装包。**

### 环境与克隆

推荐使用 Node.js 24、npm、Python 3.11 或更高版本、Git、Bash 和 curl。完整构建还需要 Rust、Cargo 和 rustup。浏览器测试使用 Chrome。当前在 Apple Silicon Mac 上用已有依赖完成过构建，尚未在空白机器上验证全部安装步骤。

先克隆仓库，在根目录运行基础测试。测试会在临时目录生成示例文件，不需要额外下载研究数据。

~~~sh
git clone https://github.com/MedTiLab/Medhelp-bioplatform.git
cd Medhelp-bioplatform
node --test tests/sources.test.mjs
~~~

### 获取上游源码

以下两种方式任选其一。12 个工具使用 [来源清单](sources.lock.json) 锁定的源码。第 13 个工具 Mol* 会在下一步通过 npm 安装。

#### reference 下载

首次安装建议直接运行下方的[批量下载命令](#从-github-下载)。如果只缺少某个工具，点击表中的「下载 ZIP」，把压缩包保存在项目目录外，再按[离线导入步骤](#离线导入单个项目)导入。脚本会校验并创建对应目录，无需手动解压。

| 工具 | 本机目录 | 锁定的提交 | 上游源码 |
| --- | --- | --- | --- |
| FigSmith | `reference/figsmith/` | `ba76044ea7c2` | [下载 ZIP](https://codeload.github.com/jameshyojaelee/FigSmith/zip/ba76044ea7c29ef0e4e9853cde22fe1faf2756e2) |
| BioSketcher | `reference/biosketcher/` | `5b08c97ab6ee` | [下载 ZIP](https://codeload.github.com/stephenturner/biosketcher/zip/5b08c97ab6eeaad75c035c25ac47b33a567dd7eb) |
| Pixelogy | `reference/pixelogy/` | `1888ad49a346` | [下载 ZIP](https://codeload.github.com/jameshyojaelee/Pixelogy/zip/1888ad49a346f1ef4cba34f918044bb54cb1f034) |
| FlowCyto | `reference/flowcyto/` | `41c1af5e0e63` | [下载 ZIP](https://codeload.github.com/jameshyojaelee/FlowCyto/zip/41c1af5e0e631990e9c509af15fcd6ef92ff6576) |
| CytoCount | `reference/cytocount/` | `67d2057cd83b` | [下载 ZIP](https://codeload.github.com/jameshyojaelee/CytoCount/zip/67d2057cd83bc664213ce4699915ef35d7690fce) |
| SciDigitizer | `reference/scidigitizer/` | `9706ff9547da` | [下载 ZIP](https://codeload.github.com/quchongbing/SciDigitizer/zip/9706ff9547da340a651921ebb6bf587763342171) |
| SigCurve | `reference/sigcurve/` | `0f4dab03dbdf` | [下载 ZIP](https://codeload.github.com/jameshyojaelee/SigCurve/zip/0f4dab03dbdf8ae96a03c2816023259be958ae47) |
| pStash | `reference/pstash/` | `799189b529b2` | [下载 ZIP](https://codeload.github.com/jameshyojaelee/pStash/zip/799189b529b2cb3503add7020b21433853e8f0b4) |
| BondSmith | `reference/bondsmith/` | `734133526e54` | [下载 ZIP](https://codeload.github.com/jameshyojaelee/BondSmith/zip/734133526e547afbaa931be2563aaffbeaa64fd5) |
| Cytoscape Web | `reference/cytoscape/` | `df1e060285ad` | [下载 ZIP](https://codeload.github.com/cytoscape/cytoscape-web/zip/df1e060285adcb8a0460eefba2c96d4c2b608905) |
| GelFigure | `reference/gelfigure/` | `3dbd7416545c` | [下载 ZIP](https://codeload.github.com/poplarity/GelFigure/zip/3dbd7416545cfc80dde09b07b02f879e3286362b) |
| BlotFigure | `reference/blotfigure/` | `4296a027bf9b` | [下载 ZIP](https://codeload.github.com/poplarity/BlotFigure/zip/4296a027bf9bd16953fe3314841a0a8b4049d346) |

以上链接均指向 GitHub 的固定版本。完整提交号和 SHA-256 校验值见 [sources.lock.json](sources.lock.json)。Mol* 由 npm 安装，无需在 `reference/` 中手动添加。组图的[医学插图库](#医学插图库下载可选)另行提供。

#### 从 GitHub 下载

以下命令依赖 `curl`。它逐个下载 [sources.lock.json](sources.lock.json) 中的 12 个公开项目，跳过已有目录。上游可能包含各自的演示资源。脚本不会下载额外的医学插图库。若校验失败，请先核对版本和文件摘要。

~~~sh
node --input-type=module <<'NODE'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import sources from './sources.lock.json' with { type: 'json' }

for (const { repo, commit, folder } of Object.values(sources)) {
  if (existsSync('reference/' + folder)) continue
  execFileSync(process.execPath, ['scripts/add-source.mjs', repo, commit, folder], { stdio: 'inherit' })
}
NODE
npm run check:sources
~~~

#### 离线导入单个项目

若只有本机保存的上游 ZIP，可在目标目录不存在时离线恢复。提交号应使用来源清单中的完整 40 位编号。下面以计数为例，假设 ZIP 保存在下载目录中。导入其他工具时，请把上游仓库名、完整提交号、目录名和文件路径换成对应值。

```sh
node scripts/add-source.mjs jameshyojaelee/CytoCount 67d2057cd83bc664213ce4699915ef35d7690fce cytocount "$HOME/Downloads/CytoCount-67d2057cd83bc664213ce4699915ef35d7690fce.zip"
python3 scripts/unpack.py cytocount
```

导入时核对提交、许可和摘要。省略最后的本机路径会请求 GitHub。脚本在临时目录解压，`reference/` 里只放校验通过的目录。

#### 医学插图库下载（可选）

只有在 FigSmith 中使用扩展医学插图时才需要这套素材。请从[上游发行页 v2026.10.20-ccby](https://github.com/jerryyao46-ux/medical-research-illustration-library/releases/tag/v2026.10.20-ccby) 获取全部 6 个 ZIP，合计约 3.98 GB。仅下载上游仓库的源码包不会得到这些素材。

[第 1 卷](https://github.com/jerryyao46-ux/medical-research-illustration-library/releases/download/v2026.10.20-ccby/medical-illustration-library-data-01-of-06.zip) · [第 2 卷](https://github.com/jerryyao46-ux/medical-research-illustration-library/releases/download/v2026.10.20-ccby/medical-illustration-library-data-02-of-06.zip) · [第 3 卷](https://github.com/jerryyao46-ux/medical-research-illustration-library/releases/download/v2026.10.20-ccby/medical-illustration-library-data-03-of-06.zip) · [第 4 卷](https://github.com/jerryyao46-ux/medical-research-illustration-library/releases/download/v2026.10.20-ccby/medical-illustration-library-data-04-of-06.zip) · [第 5 卷](https://github.com/jerryyao46-ux/medical-research-illustration-library/releases/download/v2026.10.20-ccby/medical-illustration-library-data-05-of-06.zip) · [第 6 卷](https://github.com/jerryyao46-ux/medical-research-illustration-library/releases/download/v2026.10.20-ccby/medical-illustration-library-data-06-of-06.zip) · [SHA-256 校验清单](https://github.com/jerryyao46-ux/medical-research-illustration-library/releases/download/v2026.10.20-ccby/RELEASE_SHA256SUMS.txt)

1. 下载全部分卷，按上游校验清单核对文件。若本机已有插图库，请先核对版本，保留原目录。
2. 将 6 个 ZIP 依次解压到同一个父目录，合并同名的 `medical-illustration-library/` 文件夹。将合并好的文件夹放在 `reference/` 下。
3. 确认 `reference/medical-illustration-library/licenses/assets_redistribution_manifest.jsonl` 存在。使用插图前，请查看[素材许可与署名说明](THIRD_PARTY_NOTICES.md#组图中的医学科研绘图素材库)。

### 安装依赖与编译引擎

在新副本中运行以下命令。`npm ci` 会重建根目录的 `node_modules/`。`npm run prepare:sources` 先校验源码，再把各工具的依赖安装到 `vendor/packages/`。如果已有完整的依赖环境，可以先用 `npm run check:sources` 和 `npm run check:deps` 核对。

~~~sh
npm ci
npm run prepare:sources
npm run check:deps
~~~

首次编译请使用 Rust 1.92 或更新版本。`scripts/wasm.sh` 负责生成 Pixelogy、FigSmith 和 BondSmith 的网页引擎，可能安装所需的工具链和 wasm-bindgen。FigSmith 还会离线编译本机组件，先用 Cargo 联网准备依赖。

~~~sh
rustup target add wasm32-unknown-unknown
bash scripts/wasm.sh
cargo fetch --locked --manifest-path app/figsmith/runner/Cargo.toml
~~~

网页引擎位于 `vendor/wasm/`，编译缓存位于 `.cache/rust/`。如有同版本的引擎和绑定工具，可直接复用。

### 运行网页版

源码和依赖就绪后，在仓库根目录执行以下命令。构建成功后，网页保存在 `dist/app/`。如需保留上次的网页产物，可将第一行换为 `BP_KEEP_PREVIOUS=1 npm run build`。

```sh
npm run build
PORT=5281 npm run app:preview
```

打开[本机首页](http://127.0.0.1:5281/)。按 ⌘K 搜索工具，按 ⇧⌘A 展开或收起助手。要停止服务，在启动它的终端按 Ctrl+C。刷新或关闭页面前，请先保存正在编辑的项目。

预览服务还提供助手、MCP 和本机插图库接口。直接双击生成的 HTML 文件无法使用这些接口。

### 单独构建在线体验版

[在线体验版](https://medtilab.github.io/Medhelp-bioplatform/)只用四个带示例的网页工具。在新克隆的仓库中运行下面的命令，脚本会补齐并核验这四个工具的源码。无需安装 Rust 或下载医学插图库。

~~~sh
npm ci --ignore-scripts
python3 app/pages/sources.py
npm run pages:build
python3 -m http.server 5283 --bind 127.0.0.1 --directory dist/pages
~~~

打开[本机体验页](http://127.0.0.1:5283/)。[发布流程](.github/workflows/pages.yml)只部署 `dist/pages/`。体验版保留本地命令，未连接模型、MCP 和本机素材服务。

### 开发模式

```sh
npm run dev
```

首次构建完成后打开 [开发首页](http://127.0.0.1:5283/)。修改并保存 `app/` 下的网页代码或翻译后，开发模式会自动重建，并在成功后刷新浏览器。构建出错时，终端会显示原因，浏览器保留上次成功的版本。刷新会重新加载整页，调试时请先保存页面里的工作。

开发产物在 `.cache/` 下，按 Ctrl+C 停止服务并清理。已有开发服务时，重复运行会显示现有地址。可用 `PORT=5290 npm run dev` 换端口。不同端口的浏览器数据各自保存。

### 使用示例

**试一次跨工具传送**　进入「计数」，打开明场示例。等计数完成后，在右侧助手的「本页操作」里选择「送到统计」。确认后核对统计页的 CSV 预览，决定是否应用。使用示例前请先保存当前工作。

- 首页按 ⌘K 搜索。按 ⇧⌘A 展开或收起助手。返回首页再进入工具，可以继续当前标签页里的工作。刷新或关闭前请保存。
- 首页右上角「设置」选择服务、API 和支持工具调用的模型。在输入框下方选「直接操作」会立即保存，助手和已授权的本机 MCP 客户端都能连续操作。也可以选逐次确认或只读。没有模型也能粘贴 CSV 建表作图、指定统计检验或按格式画流程图。
- 每个工具单独保存对话、草稿和选中的会话。左上角管理本页对话，右上角可新建，点「…」可压缩当前上下文。单轮删除在原消息下方确认，整段删除在列表对应行确认。
- 在图像页说「打开样例」，再说「打开示意图」。进入示意图后可说「打开细胞结构样例」「把“Nucleus”改成“细胞核”」。这些操作在本机完成。也可直接打开[示意图样例](http://127.0.0.1:5281/?tool=biosketcher&example=cell)，已有内容的画板会保留。
- 在[示意图](http://127.0.0.1:5281/?tool=biosketcher)里选好支持工具调用的模型，直接说「给我做一个肺癌的机制图」。助手会把阶段、路径和图标做成可编辑图层。新图会替换画板，可以撤销。也可说「画流程图：收集 → 测量 → 分析 → 导出」，这条不需要模型。
- MCP 默认关闭。需要时在设置中启用共享、复制配置并保存。客户端使用标准输入输出通信。`npm start` 单独启动 MCP 服务，网页服务需另行启动。更新后请重启 5281 预览和 MCP 客户端，刷新浏览器。详见 [助手配置、示例与测试](docs/pi-verification.md)。

开启本机 MCP 后，源码预览可以直接使用 SigCurve 和 Pixelogy 自带的 stdio 服务。在统计页说「用原生 MCP 复核当前表的描述统计」或「复核 Welch t 检验」，在图像页说「列出原生 MCP 示例」。复核只读整张普通列数据表，在临时工作区计算。要把分析写入当前项目，可以说「做 Welch t 检验」。服务不可用时，平台保留原有页面方法。

### 项目目录

[工具登记表](app/shared/installed.json) 决定构建范围。下表也列出本机准备或构建后才会出现的目录。

| 路径 | 内容 |
| --- | --- |
| `app/frame/`、`app/shared/` | 首页、助手、主题切换、工具状态和传送接口 |
| `app/<工具编号>/`、`app/i18n/`、`app/themes/` | 各工具接入代码、界面翻译和主题适配 |
| `app/pi/`、`app/mcp/` | 模型服务和页面控制 |
| `app/desktop/` | 本机 HTTP 服务与独立的桌面集成代码 |
| `scripts/`、`tests/`、`docs/` | 依赖准备、检查脚本、回归测试和项目记录 |
| `reference/` | [下载 12 份上游源码](#reference-下载)和[可选医学插图库](#医学插图库下载可选) |
| `vendor/packages/`、`vendor/wasm/` | 独立的 npm 包、网页计算引擎和绑定文件 |
| `vendor/bin/`、`vendor/rustup/` | 本地 WebAssembly 工具和 Rust 工具链 |
| `.cache/`、`dist/app/`、`test-results/` | 构建临时文件和日志、网页产物、测试报告与导出样例 |

本地快照、依赖、构建产物和测试结果不进入 Git。

#### 源码目录和校验

上游源码只存放在 `reference/`。以计数为例，网页和对照测试直接读取带 MIT 许可的 `reference/cytocount/`。中文界面、助手和跨工具传送的接入代码放在 `app/cytocount/`。上游项目名和版本保存在 [来源清单](sources.lock.json)，文件夹名不含分支或提交号。

| 用途 | `reference/` 中的目录 |
| --- | --- |
| 测量和取数 | `pixelogy/`、`flowcyto/`、`cytocount/`、`scidigitizer/` |
| 统计、分子和网络 | `sigcurve/`、`pstash/`、`bondsmith/`、`cytoscape/` |
| 制图 | `figsmith/`、`biosketcher/`、`gelfigure/`、`blotfigure/` |
| [FigSmith 的医学插图库](#医学插图库下载可选) | `medical-illustration-library/` |

结构工具 Mol* 直接使用 `vendor/packages/molstar/` 下的 npm 包。组图会在搜索和插入时读取本机插图库，按素材清单核对许可及文件摘要。插图库没有单独的工具入口。

运行 `npm run check:sources` 只做校验。它会按文件相对路径和内容计算 SHA-256，核对每个上游目录，忽略 `target/`、`.git/` 和 `.DS_Store`。请将 `node_modules/` 留在源码目录之外。`tree` 记录目录摘要，`archiveSha256` 保留上游压缩包的摘要。日常开发不需要压缩包。校验不通过时先核对差异，并在项目外保留旧目录。

### 验证

先准备网页产物。FigSmith 的导出对照测试使用 `.cache/baselines/figsmith/` 中的原版网页，也可用 `FIGSMITH_ORIGINAL` 指定其目录。下列命令均在项目根目录执行。

| 命令 | 检查内容 |
| --- | --- |
| `npm run check` | 源码校验、单元测试、类型、网页入口、许可和本机服务 |
| `npm run app:check -- --quick` | 在 Chrome 中快速检查 13 个工具的启动、主题和页面切换 |
| `npm run app:check` | 13 页的启动、主题、助手、窗口布局和已有导出对照用例 |
| `npm run app:check:pi` | 助手设置、取消、确认、状态变化和 17 个旧入口的拦截 |
| `npm run app:workflows` | 本机助手 SDK、本机模拟模型回复和 Chrome 工具操作 |
| `npm run app:check:direct` | 13 页直接操作、文件保护、前后台组图和统计、助手连续调用与对话管理 |
| `npm run app:check:mcp` | 真实 MCP 客户端的授权、跨页回执和逐页操作 |

报告在 `test-results/checks/` 和 `test-results/workflows/`。模拟模型用于复测调用流程，不能据此判断云端模型的自然语言理解准确率。详见 [逐页测试记录](docs/pi-verification.md)。

[返回开发指南](#开发指南) · [单独打开开发文档](docs/development.md) · [查看 Agent 安装与验收步骤](docs/agent-install.md)

## 本机数据与助手权限

- **本机保存。** 每个工具分别保留对话、草稿和操作回执。它们保存在当前浏览器里，不同端口的记录彼此独立。分享截图或提交问题前，请检查文件名、样本名和页面内容。
- **操作权限。** 可选择只读、逐次确认或直接操作。按「停止」可中断后续步骤。已经执行的修改需要在原工具中核对或撤销。
- **外部模型。** 页面共享默认关闭。你输入的文字、可用命令和状态标志会发给所选服务。追问时可带上同一模型刚才看过的问答和它提出的操作。开启页面共享后，文件名、表格、参数、结果和本页对话摘要等也可能发送给该服务。
- **本机服务。** 本机模型和获准访问的 MCP 客户端可以读取更详细的页面内容。MCP 默认关闭。请只连接可信服务，并留意[操作权限和数据共享范围](docs/pi-verification.md#先设置权限)。

## 开源协议与署名

**Medhelp-bioplatform 团队编写的平台代码采用 [MIT 开源协议](LICENSE)。** 你可以使用、修改、分发和商用这些代码。复制软件或其中的实质性部分时，须保留版权声明和许可声明。软件按原样提供，不附带担保。完整条款以仓库根目录的 [LICENSE](LICENSE) 为准。

Copyright (c) 2026 Medhelp-bioplatform contributors

**上游工具。** 当前接入的 13 个工具的主体代码也采用 MIT 协议，版权归各自的原作者和贡献者。平台的许可不替代各项目的许可。若在论文或项目中使用了某个工具，建议注明工具名称和版本，并查看原项目推荐的引用方式。

**插图、图标和其他素材。** 使用 BioSketcher 图标、FigSmith 素材或医学插图库中的图片时，请按具体素材核对作者、来源和许可。有的素材要求署名、标明修改，或以相同方式共享。字体、示例和运行依赖也各有许可。

| 需要查找的内容 | 在哪里看 |
| --- | --- |
| 各工具的版本、来源和原作者版权声明 | [13 个工具的许可与署名](THIRD_PARTY_NOTICES.md#13-个工具) |
| 医学插图、BioSketcher 图标与字体的使用条件 | [图标、素材和字体](THIRD_PARTY_NOTICES.md#图标素材和字体) |
| 运行库、开发依赖及其他第三方说明 | [第三方许可与署名全文](THIRD_PARTY_NOTICES.md) |
| 构建时收集的各工具许可原文 | 启动预览后，点首页右上角「开源许可」，或打开 [本机许可页](http://127.0.0.1:5281/licenses/) |

构建后的许可文件在 `dist/app/licenses/` 中。按工具编号打开对应目录，可以查看随该版本提供的 `LICENSE`、`NOTICE` 等文件。
