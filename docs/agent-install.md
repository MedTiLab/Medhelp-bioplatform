# 用 Agent 安装 Medhelp-bioplatform

目标是在本机启动生物学实验工具集合的网页版，并核对首页和 13 个工具入口。以下命令适用于 macOS 的终端。在 Apple Silicon 上使用已有依赖完成过构建和测试。其他系统及空白机器上的完整安装尚未验证。

## 1. 检查环境与目录

先检查当前目录和剩余空间。首次准备会从 GitHub、npm 和 Rust 软件源获取上游项目、依赖和编译工具，需要预留数 GB 空间。上游项目可能自带演示文件。网页构建不需要研究数据集、额外的医学插图库、桌面安装包或外部模型。

~~~sh
pwd
df -h .
git --version
node --version
npm --version
python3 --version
curl --version
rustup --version
rustc --version
cargo --version
~~~

推荐 Node.js 24、Python 3.11 以上（含 3.11）、Rust 1.95 和 macOS Command Line Tools。还需要 Bash、npm、curl、Git 和 rustup。缺少工具时，按本机已有的包管理方式补齐。Chrome 用于浏览器检查。

新安装时在工作目录的父目录执行以下命令。已有副本先核对仓库来源和 `git status`，从已有项目根目录继续。需要保留原来的依赖和构建结果时，另选空目录克隆。

~~~sh
git clone https://github.com/MedTiLab/Medhelp-bioplatform.git
cd Medhelp-bioplatform
~~~

后续命令均在仓库根目录执行。先用下面的测试核对导入逻辑。任何步骤失败时，先查明原因再继续。

~~~sh
node --test tests/sources.test.mjs
~~~

## 2. 获取锁定的源码

[项目首页的 reference 下载表](../README.md#reference-下载)列出了每个工具的官方 ZIP 和目标目录。使用下方命令批量准备时，无需再逐个下载。

平台使用 12 份上游源码。第 13 个工具 Mol* 随 npm 依赖准备。以下命令按 [来源清单](../sources.lock.json) 调用仓库内的导入脚本。只获取缺少的目录，再核对全部目录。请保留锁文件和原有目录。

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

校验失败时，记录具体项目和报错。不要改写摘要、自动换用最新分支或覆盖现有文件。已有对应版本的压缩包时可[离线导入单个项目](development.md#离线导入单个项目)。

## 3. 安装依赖并编译

在新副本中执行以下命令。已有副本的根依赖若已齐全，可跳过 `npm ci`，它会重建根目录的 `node_modules/`。已有上游依赖可先运行 `npm run check:deps`，通过后跳过 `npm run prepare:sources`。

~~~sh
npm ci
npm run prepare:sources
npm run check:deps
~~~

首次构建网页引擎时运行以下命令。脚本会按需为 BondSmith 安装项目专用的 Rust 工具链。使用现成的 `wasm-bindgen` 时，请核对版本与项目匹配。本机验证使用 0.2.130。FigSmith 构建组件会进行离线编译，所以要先用 Cargo 准备依赖。

~~~sh
rustup target add wasm32-unknown-unknown
bash scripts/wasm.sh
cargo fetch --locked --manifest-path app/figsmith/runner/Cargo.toml
~~~

如果已有同版本的网页引擎和绑定工具，可以复用。构建和检查时用以下命令。`npm run build` 成功后会替换当前网页产物，设置 `BP_KEEP_PREVIOUS=1` 可保留上一版。

~~~sh
BP_KEEP_PREVIOUS=1 npm run build
npm test
npm run app:types
node scripts/audit-app.mjs
~~~

## 4. 启动并验证

在独立终端启动服务并保持进程运行。若端口已被占用，核对已有服务，或改用其他空闲端口并同步修改下面的地址。保留其他进程。

~~~sh
PORT=5281 npm run app:preview
~~~

在另一个终端核对首页和每个入口。完整测试还需在浏览器中检查实际页面。

~~~sh
PORT=5281 node --input-type=module <<'NODE'
import tools from './app/shared/installed.json' with { type: 'json' }
const ids = Object.keys(tools)
if (ids.length !== 13) throw Error('工具清单数量变化，请核对当前版本')
for (const id of ['', ...ids]) {
  const url = 'http://127.0.0.1:' + process.env.PORT + '/' + (id ? id + '/' : '')
  const response = await fetch(url)
  if (!response.ok || !/<html\b/i.test(await response.text())) throw Error(url)
  console.log('通过', id || '首页')
}
NODE
~~~

打开 [本机首页](http://127.0.0.1:5281/)，核对「组图」「示意图」和搜索框。进入「示意图」，用空白画板在右侧输入「打开细胞结构样例」。确认画布出现细胞结构图，再输入「把“Nucleus”改成“细胞核”」，核对原图上的文字确实改变。这两步走本机命令，无需连接外部模型。若浏览器自动化不可用，说明只完成了哪些检查。

最后报告安装目录、实际访问地址、已通过和未通过的检查。告诉用户在启动服务的终端按 Ctrl+C 可停止服务。请把模型服务的配置和授权留给用户，默认保留页面共享关闭状态。

[返回项目首页](../README.md) · [开发与故障排查](development.md)
