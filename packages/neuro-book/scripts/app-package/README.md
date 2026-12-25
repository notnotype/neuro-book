<img src="https://raw.githubusercontent.com/notnotype/neuro-book/master/docs/images/readme/neurobook-lockup-horizontal-badge.svg" width="360" alt="NeuroBook" />

# NeuroBook

写长篇小说的创作 IDE。正文、设定、剧情和 AI 在同一部作品里：在哪一章改了一条设定或剧情，后面的人物状态、伏笔和“谁知道什么”跟着重算，AI 动笔前读的也是这份账。作品是你电脑上的一个文件夹，正文是普通的 Markdown，随时能带走。这个包是 NeuroBook 应用本身，带命令 `nbook`。

<img src="https://raw.githubusercontent.com/notnotype/neuro-book/master/docs/images/readme/hero-zh.webp" width="100%" alt="NeuroBook：写作景里的稿纸，旁边是随章节演变的人物档案与因果网" />

- **五景与完整 IDE**：写作、设定、因果、编排、Agent 五个场景，一键换到带文件树与分栏的 IDE。
- **世界引擎**：选任意一章，看人物、物品与关系那时的样子；故事时间支持自定义历法、模糊说法与多条世界线。
- **剧情账**：因果网、章节编排、伏笔轴与知情表；动笔前出简报，写完后查穿帮。
- **Agent、Bot 与 Codex**：读写作品，也能写代码、操作本机文件、运行命令；外部 Agent 可以经 MCP 或 `nbook` 接入。
- **扮演剧场（实验性）**：导入 SillyTavern 文字卡，把演出来的段落收成章节或设定。

当前处于 canary 阶段（0.21.x），界面与接口仍会变。截图与路线图见[仓库首页](https://github.com/notnotype/neuro-book#readme)。不想先装 Bun 的话，可以直接从 [Releases](https://github.com/notnotype/neuro-book/releases) 下载 Windows 或 macOS（Apple Silicon，预览）桌面版，与 `nbook` 共用数据目录。

## 安装

需要 [Bun](https://bun.sh) {{bun}}。NeuroBook 只在 Bun 上运行，不能用 Node 运行。

```sh
bun add -g @notnotype/neuro-book
```

装完之后命令是 `nbook`。不要运行 `bunx nbook`：npm 上叫 `nbook` 的是别人的包。

## 启动

```sh
nbook
```

在前台启动本地服务、打开浏览器；按 Ctrl-C 停止。再运行一次 `nbook` 会打开已经在运行的那个。

- `--no-open`：不打开浏览器，只打印地址。
- `--port <端口>`：换 HTTP 端口。不给时用 4217，被占用会自动顺延到下一组；给了的端口被占用时启动失败。
- `--safe-mode`：不加载第三方插件，插件拖垮启动时用它进来再禁用或卸载。
- `--json`：结果以一个 JSON 对象写到标准输出，给脚本与 Agent 用。

服务只监听本机回环地址。在远程机器上运行时，用 `ssh -L 4217:127.0.0.1:4217 <机器>` 转发后在本机打开。

Agent 默认以你的系统用户身份直接执行，不逐次询问；想先看再动，在对话输入框旁切到“执行前先问”。

## 接入外部 Agent

```sh
nbook integrate codex    # 或 nbook integrate claude
```

把随包的 Skill 装进 Codex 或 Claude Code，让它们知道怎样用 `nbook` 读写作品。用 MCP 连接的配置在设置窗口的“外部 Agent”页，可以直接复制。

## 数据放在哪里

状态（设置、日志、插件、作品登记）放在平台的数据目录：Linux 是 `~/.local/share/neuro-book`（遵守 `XDG_DATA_HOME`），macOS 是 `~/Library/Application Support/NeuroBook`，Windows 是 `%LOCALAPPDATA%\NeuroBook`。用 `--state-root <目录>` 或环境变量 `NBOOK_STATE_ROOT` 换一个；一个状态根同一时间只跑一个 NeuroBook。作品目录缺省在你的文档目录下的 `NeuroBook`（系统没有文档目录时在主目录下，即 `~/NeuroBook`），设置窗口的“作品”分区里可以改。

## 插件

```sh
nbook plugin list
nbook plugin install <插件的 dist 目录>
nbook plugin disable <id>
nbook plugin uninstall <id>
```

插件完全受信任：装上之后它能访问全部作品、服务器与本机资源，只装你信任的来源。安装、启停与卸载都写进登记表，重启 NeuroBook 后生效。写插件用 SDK 包 `@notnotype/nb-plugin-sdk`：`bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin` 生成一个能直接构建的插件，作者文档随 SDK 包分发。

## 升级

先停掉运行中的 NeuroBook（在它的终端按 Ctrl-C），再 `bun add -g @notnotype/neuro-book@latest`。运行中升级会在它脚下换掉文件：已经在运行的那个打不开新的作品，`nbook` 也会提示版本不同。

从 0.20 或更早版本升级时，世界数据换过格式，旧世界要先迁移才能打开：

```sh
nbook migrate --all --dry-run
nbook migrate --all
```

`nbook migrate` 从 0.21.3 起提供，先用 `nbook --version` 看版本。npm 上还没有这一版时，用[最新的 GitHub Release](https://github.com/notnotype/neuro-book/releases/latest)：Windows 安装版在设置里打开“在终端里能用 nbook”，就能在终端运行；两边共用数据目录。

第一条只看报告、不改文件；第二条迁移应用数据与书架上的全部作品，转换前自动备份原来的世界。只迁移一部作品用 `nbook migrate <作品目录>`，看哪些做过用 `--status`。

## 许可

AGPL-3.0-only，见 `LICENSE`。这个包里是构建产物；对应的源码在 <https://github.com/notnotype/neuro-book>，构建所用的提交是 `{{commit}}`（目录 `packages/neuro-book`）。随包分发的第三方代码与字体的许可见 `THIRD-PARTY-NOTICES.md`。
