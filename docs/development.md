# 开发环境与使用指南

[返回项目首页](../README.md) · [工具图集](gallery.html) · [助手操作示例](pi-verification.md)

## 首次克隆

仓库提供平台源码、中文界面、工具接入代码、构建脚本和测试。**不包含研究数据集、医学插图库、上游源码快照、编译产物或安装包。** 首次构建请先[准备开发环境](#在新环境恢复)。

使用 Node.js 24 和 Python 3.11 或更新版本，可以先离线检查工具清单、源码导入和依赖准备逻辑。测试会在临时目录内生成示例文件。

~~~sh
git clone https://github.com/MedTiLab/Medhelp-bioplatform.git
cd Medhelp-bioplatform
node --test tests/sources.test.mjs
~~~

## 运行网页版

本项目使用 Node.js 24、npm 和本地工具快照。下面的命令适用于依赖已备齐的开发环境。在仓库根目录执行。

```sh
npm run build
PORT=5281 npm run app:preview
```

打开 [本机首页](http://127.0.0.1:5281/)。如果服务已经在运行，直接打开即可。`npm run build` 只生成网页到 `dist/app/`。预览服务还提供助手、MCP 和医学插图库接口，直接双击 HTML 无法使用这些接口。

### 单独构建在线体验版

[在线体验版](https://medtilab.github.io/Medhelp-bioplatform/)只用四个带示例的网页工具。在新克隆的仓库中运行下面的命令，脚本会补齐并核验这四个工具的源码。无需安装 Rust 或下载医学插图库。

~~~sh
npm ci --ignore-scripts
python3 app/pages/sources.py
npm run pages:build
python3 -m http.server 5283 --bind 127.0.0.1 --directory dist/pages
~~~

打开[本机体验页](http://127.0.0.1:5283/)。[发布流程](../.github/workflows/pages.yml)只部署 `dist/pages/`。体验版保留本地命令，未连接模型、MCP 和本机素材服务。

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
- MCP 默认关闭。需要时在设置中启用共享、复制配置并保存。客户端使用标准输入输出通信。`npm start` 单独启动 MCP 服务，网页服务需另行启动。更新后请重启 5281 预览和 MCP 客户端，刷新浏览器。详见 [助手配置、示例与测试](pi-verification.md)。

开启本机 MCP 后，源码预览可以直接使用 SigCurve 和 Pixelogy 自带的 stdio 服务。在统计页说「用原生 MCP 复核当前表的描述统计」或「复核 Welch t 检验」，在图像页说「列出原生 MCP 示例」。复核只读整张普通列数据表，在临时工作区计算。要把分析写入当前项目，可以说「做 Welch t 检验」。服务不可用时，平台保留原有页面方法。

## 目录

[工具登记表](../app/shared/installed.json) 决定构建范围。下表也列出本机准备或构建后才会出现的目录。

| 路径 | 内容 |
| --- | --- |
| `app/frame/`、`app/shared/` | 首页、助手、主题切换、工具状态和传送接口 |
| `app/<工具编号>/`、`app/i18n/`、`app/themes/` | 各工具接入代码、界面翻译和主题适配 |
| `app/pi/`、`app/mcp/` | 模型服务和页面控制 |
| `app/desktop/` | 本机 HTTP 服务与独立的桌面集成代码 |
| `scripts/`、`tests/`、`docs/` | 依赖准备、检查脚本、回归测试和项目记录 |
| `reference/` | 12 份上游源码和 1 个医学插图库，源码文件按来源清单核验 |
| `vendor/packages/`、`vendor/wasm/` | 独立的 npm 包、网页计算引擎和绑定文件 |
| `vendor/bin/`、`vendor/rustup/` | 本地 WebAssembly 工具和 Rust 工具链 |
| `.cache/`、`dist/app/`、`test-results/` | 构建临时文件和日志、网页产物、测试报告与导出样例 |

本地快照、依赖、构建产物和测试结果不进入 Git。

### 源码目录和校验

[逐个下载 12 个锁定版本的源码 ZIP](../README.md#reference-下载) · [下载可选的医学插图库](../README.md#医学插图库下载可选)

上游源码只存放在 `reference/`。以计数为例，网页和对照测试直接读取带 MIT 许可的 `reference/cytocount/`。中文界面、助手和跨工具传送的接入代码放在 `app/cytocount/`。上游项目名和版本保存在 [来源清单](../sources.lock.json)，文件夹名不含分支或提交号。

| 用途 | `reference/` 中的目录 |
| --- | --- |
| 测量和取数 | `pixelogy/`、`flowcyto/`、`cytocount/`、`scidigitizer/` |
| 统计、分子和网络 | `sigcurve/`、`pstash/`、`bondsmith/`、`cytoscape/` |
| 制图 | `figsmith/`、`biosketcher/`、`gelfigure/`、`blotfigure/` |
| FigSmith 的医学插图库 | `medical-illustration-library/` |

结构工具 Mol* 直接使用 `vendor/packages/molstar/` 下的 npm 包。组图会在搜索和插入时读取本机插图库，按素材清单核对许可及文件摘要。插图库没有单独的工具入口。

运行 `npm run check:sources` 只做校验。它会按文件相对路径和内容计算 SHA-256，核对每个上游目录，忽略 `target/`、`.git/` 和 `.DS_Store`。请将 `node_modules/` 留在源码目录之外。`tree` 记录目录摘要，`archiveSha256` 保留上游压缩包的摘要。日常开发不需要压缩包。校验不通过时先核对差异，并在项目外保留旧目录。

## 在新环境恢复

仓库不包含全部上游快照。单独克隆仓库和安装根目录依赖不足以复现完整工作区。当前验证环境为 Apple Silicon macOS、Node.js 24.14.1、Python 3.14 和 Chrome（校验脚本需要 Python 3.11 或更新版本）。

1. [下载锁定的 12 个上游项目](#从-github-获取锁定的上游项目)，也可以从本地 ZIP 导入。组图素材搜索需要 `reference/medical-illustration-library/`，使用 2026.10.20-ccby 版，包含原图、可用素材清单、来源和许可。仅生成网页时可以不带素材库。
2. 运行 `npm ci` 安装根依赖。运行 `npm run prepare:sources` 校验源码，在 `vendor/packages/` 内按工具安装依赖。用 `npm run check:deps` 复核。
3. `vendor/wasm/` 保存 Pixelogy、FigSmith 的网页绑定和 BondSmith 的 WASM 引擎。从源码编译前，请安装 Rust、Cargo 和 rustup，运行 `rustup target add wasm32-unknown-unknown`，再执行 `bash scripts/wasm.sh`。脚本可能安装 Rust 工具链和 wasm-bindgen，编译缓存写入 `.cache/rust/`。未在空白机器验证从零恢复。
4. 首次构建组图时会离线编译 FigSmith 组件。请用 Rust 1.92 或更新版本，先联网运行 `cargo fetch --locked --manifest-path app/figsmith/runner/Cargo.toml` 缓存依赖。随后可以[构建和启动网页](#运行网页版)。

### 从 GitHub 获取锁定的上游项目

以下命令依赖 `curl`。它逐个下载 [sources.lock.json](../sources.lock.json) 中的 12 个公开项目，跳过已有目录。上游可能包含各自的演示资源。脚本不会下载额外的医学插图库。若校验失败，请先核对版本和文件摘要。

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

### 离线导入单个项目

若只有本机保存的上游 ZIP，可在目标目录不存在时离线恢复。提交号应使用来源清单中的完整 40 位编号。下面以计数为例，最后一个参数指向保存在项目外的文件。

```sh
node scripts/add-source.mjs jameshyojaelee/CytoCount 67d2057cd83bc664213ce4699915ef35d7690fce cytocount /path/to/CytoCount-67d2057cd83b.zip
python3 scripts/unpack.py cytocount
```

导入时核对提交、许可和摘要。省略最后的本机路径会请求 GitHub。脚本在临时目录解压，`reference/` 里只放校验通过的目录。

## 验证

先准备网页产物。FigSmith 的导出对照测试使用 `.cache/baselines/figsmith/` 中的原版网页，也可用 `FIGSMITH_ORIGINAL` 指定其目录。下列命令均在项目根目录执行。

| 命令 | 检查内容 |
| --- | --- |
| `npm run check` | 源码校验、单元测试、类型、网页入口、许可和本机服务 |
| `npm run app:check` | 13 页的启动、主题、助手、窗口布局和已有导出对照用例 |
| `npm run app:check:pi` | 助手设置、取消、确认、状态变化和 17 个旧入口的拦截 |
| `npm run app:workflows` | 本机助手 SDK、本机模拟模型回复和 Chrome 工具操作 |
| `npm run app:check:direct` | 13 页直接操作、文件保护、前后台组图和统计、助手连续调用与对话管理 |
| `npm run app:check:mcp` | 真实 MCP 客户端的授权、跨页回执和逐页操作 |

报告在 `test-results/checks/` 和 `test-results/workflows/`。模拟模型用于复测调用流程，不能据此判断云端模型的自然语言理解准确率。详见 [逐页测试记录](pi-verification.md)。

## 本机数据与许可

- 各工具可能使用浏览器存储。不同端口的存储相互独立。请将数据集、导出结果和个人凭据保存在仓库外，提交前检查文件清单。
- 外部模型默认只收到用户输入、工具编号、预设流程、公开操作和状态标志。勾选共享页面内容后，文件名、正文、表格、分析结果、本页对话摘要和近期问答也会发送给所选服务。请勿在指令里输入敏感信息。本机模型和获准的 MCP 客户端可以读取更详细的页面数据，请只连接可信服务。对话、草稿和调用回执保存在当前浏览器内，可在助手中删除。
- 本项目自写代码采用 [MIT 许可](../LICENSE)。上游工具、字体、插图、图标、示例与运行依赖保留各自许可。素材可能有署名和修改说明要求，见 [第三方许可与署名](../THIRD_PARTY_NOTICES.md) 或网页的 [开源许可页](http://127.0.0.1:5281/licenses/)。
