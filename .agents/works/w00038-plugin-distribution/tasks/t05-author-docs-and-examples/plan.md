# t05 实施计划：插件规范、作者文档、开发流程与示例

## 0. 已定的事

开发者 2026-12-08 答复“都按推荐走”：下面各条都按推荐做，备选不做。

先定义几个词：

- **作者项目**：作者写插件的源码目录，根上有作者自己的 `package.json`，构建预设从它的 `publisher`、`name` 读插件身份。
- **清单**：`nbooke build` 生成的 `dist/package.json`，安装读它；`name` 就是插件 id 的后一段。
- **教学示例**：`plugin-sdk/examples/plugins/` 下的 10 个插件与 `external/` 下的 2 个，每个对应一个场景测试，演示一种机制。
- **开发状态根**：只给开发中的插件用的 NeuroBook 状态根，和作者日常写书用的那个分开。

1. **npm 包名和清单的 `name` 是同一个字段，第 16 条的 npm 部分眼下做不到。** 清单就是 `dist/package.json`，发到 npm 时 npm 读的也是这个 `name`。所以清单写 `tts`，npm 包就叫不成 `nbook-tts`。推荐：作者项目的 `package.json` 的 `name` 仍写 `tts`（模板本来就是 `private: true`，不发 npm）；仓库名和目录名用 `nbook-tts`；`nbooke create nbook-tts` 自动去掉前缀，得到 `name: tts`。npm 包名等以后设计 npm 安装来源时再定，可行的做法是外面另包一层名为 `nbook-tts` 的 npm 包、清单放在里面，这样不动清单格式。另一种做法是作者项目的 `name` 写成 `nbook-tts`、插件名改从别的字段读：要改构建预设和 Spec，而且清单照样发不到 npm，所以不推荐。
2. **教学示例的目录名不改成 `nbook-*`。** 示例都在本仓库里，不是单独的仓库，也不发 npm，约定管不到它们。全部改名要动 41 个文件、137 行（清单见 3.5 节），收益只是外观上一致。推荐：约定写进模板、`create` 和插件规范，示例 README 加一句说明示例目录为什么不带前缀。如果开发者要改，就作为一片由脚本机械完成，先 dry run。
3. **不新增 `nbook-tts` 示例。** 一个像样的朗读插件要用到三样 SDK 还没有的东西：浏览器端读当前章节或选区的接口、插件经网络出口（`network.egress`）发请求、存 API 密钥（凭据存储从 w00027 t08 起搁置）。每一样都是要承诺兼容的公开 API，工作量各相当于一个 Task。推荐：t05 不做；把这三项写进 Work README 的后续，作为“写真实插件缺的接口”。插件规范里拿 `nbook-tts` 当命名的例子。
4. **`nbooke dev` 默认用作者项目里的开发状态根 `.nbook-dev/`；那里没有实例时，`nbooke dev` 自己起一个。** 好处是不会把半成品装进作者日常的书库，第一次运行就能一条命令走完整个循环。代价：开发实例里的书是空的，要自己建一部测试用的书，或者用 `--state-root` 指向别的目录。不推荐默认用日常状态根：开发版本每次构建都会被当作升级装进日常书库，失败的版本会留在那里。
5. **新增 `nbook restart`，放在 t02 合入之后由 t05 做。** t02 的“不做”里写着“以后可以经认领套接字加”，`nbooke dev` 正好需要它。走状态根的认领套接字（同一用户才连得上），不开 HTTP 接口：HTTP 接口要额外防网页跨站请求。
6. **模板生成 GitHub Actions 发布工作流。** 推 tag 后自动构建、执行 `nbooke pack`，并把插件包上传到 Release。好处是作者发版只需一步；代价是每个新插件仓库都依赖 `oven-sh/setup-bun`，以及 t03 定下的附件命名。推荐生成，排在 t03 合入之后。另一种做法是只在文档里给出这段 YAML。
7. **作者测试替身（SDK 的 `/testing` 子路径）另开 Task。** 它是新的公开 API（内存里的存储、设置与时钟，激活一个入口并调用它的远程方法），要另做 API 设计。t05 的文档只写现有做法：把业务逻辑写成纯函数来测，接线部分装进开发实例验证。
8. **插件规范单独写成作者文档 `plugin-sdk/GUIDELINES.md`，和 README 一起随 SDK 包发布。** 不写成 Spec：Spec 管的是产品必须做到的行为，仓库命名、README 内容、隐私声明这类作者约定不属于产品行为。产品会检查的规则（id 段、清单字段、安装复制的范围、以后的市场索引）仍以 Spec 为准，插件规范逐条链接过去，并在每条后面标出由谁检查。

## 1. Context

开发者 2026-12-08 的原话：“完善一下插件规范，插件开发文档，以及开发体系。同时可以更新一下插件的 examples，例如：插件应该以 nbook- 开头，例如 nbook-tts”。命名规则已定，见 [w00038 README](../../README.md) 第 16 条与 [ADR 0068](../../../../../docs/adr/0068-plugin-distribution-sources-and-marketplaces.md) 的“后果”。生效时机不变，安装后下次启动才生效（第 13 条）；立即重启由 [t02](../t02-restart-now/plan.md) 提供；`nbooke pack`、git 安装与更新归 t03，市场归 t04（第 14、17 条），t05 不重复设计这些，只负责作者那一侧怎么接上它们。

### 现状盘点与缺口

按作者从零开始走的顺序列出（依据 `plugin-sdk/README.md`、`template/`、`cli.ts`、[w00027 README](../../../w00027-plugin-platform/README.md) 的“后续的插件功能”，以及 t12、t15 的作者验收和 0.11.0 用户冒烟）：

| 一步 | 现在有 | 缺什么 |
|---|---|---|
| 起步 | `bunx -p … nbooke create`，模板能直接构建、类型检查和安装 | `create nbook-tts` 生成的 id 是 `my.nbook-tts`；模板 README 写的是给作者的步骤，不是插件自己的 README；没有许可证、`repository` 和发布者的提醒；只有浏览器入口的模板（`--with-server` 是 w00027 的后续项） |
| 开发循环 | `bun run dev` 构建开发版本，`nbook plugin install dist`，回终端按 Ctrl-C 后重新运行 | 每次改动要手动做三步；装进的是日常状态根；没有监视；t02 之后可以在插件页点重启，但命令行还触发不了重启 |
| 调试 | README 的“调试”：插件页、服务端日志、浏览器开发者工具、source map | 基本够用；开发实例的日志位置要跟着开发状态根写 |
| 测试 | 只能把逻辑写成 `shared/` 里的纯函数，用 `bun test` 测 | 没有测试替身（见第 0 节第 7 条） |
| 打包 | `dist/` 整个目录 | `nbooke pack`（t03） |
| 发布到 GitHub | README 的“发布”只写“把 dist 交给用户” | 版本号规则、Release 附件、tag、不在 GitHub 上的 git 仓库怎样带构建产物（t03 定格式），以及发布工作流 |
| 上市场 | 无 | 索引格式和提交方式（t04）；上架要求（w00037，现在只能预留） |
| 规范 | 规则散在 README、plugin-manifest 和 plugin-install 里 | 命名、版本与兼容、README 与许可、安全与隐私都没有集中写在一处 |
| 写真实插件 | — | 读编辑器文字、网络出口、凭据存储（第 0 节第 3 条） |

## 2. 技术选型

| 问题 | 选用 | 理由与否决 |
|---|---|---|
| 监视文件 | `node:fs` 的 `watch(根, {recursive: true})`，加去抖，构建一次只跑一个 | 仓库里 `src/server/dev/watch.ts` 已经这样用；不选 chokidar：SDK 是作者装的包，能不加依赖就不加。Windows 上 Bun 的递归监视做 S3 的实测（推断能用） |
| 解析参数 | `node:util` 的 `parseArgs` | `cli.ts` 已经在用；不为 `nbooke` 引入应用用的 commander |
| 子进程 | `Bun.spawn` 调用 PATH 上的 `nbook` | `nbooke` 只在 Bun 下运行；不直接导入应用的认领与插件管理：SDK 不依赖应用包，这样版本差异只留在 `nbook` 一侧 |
| 取正在运行的工作 | 已有的 `GET /api/runtime/work`（`src/shared/running-work.ts`） | 桌面壳托盘（`src/desktop/tray.ts`）已经这样用 |
| 重启通道 | 认领套接字的附加请求类型（`ClaimOptions.requests`） | 桌面壳的 `open-window`（`src/desktop/lock.ts`）是先例；否决 HTTP：见第 0 节第 5 条 |
| 文档里的链接改写 | 推广 `plugin-sdk/pack.ts` 现有的 `packageLink` 与 `specCopy` | 不新写 |

## 3. 关键设计

### 3.1 命名约定落到工具：`plugin-sdk/create-plugin.ts`、`src/plugin-platform/build/build-plugin.ts`

- `create` 推导 `name` 时，如果来源（已有 `package.json` 的 `name` 或目录名）以 `nbook-` 开头，就去掉这个前缀；显式给了 `--name` 的照原样使用。去掉前缀后不合 id 段规则时，报错照旧并提示用 `--name`。
- 构建预设：作者 `package.json` 的 `name` 以 `nbook-` 开头时给警告（不让构建失败）：“清单的 name 不带 nbook- 前缀，插件 id 会是 <publisher>.nbook-…；仓库名才用这个前缀”。只警告：已经发出去的 id 不能改。
- `create` 结束时的“下一步”加两行：建议的仓库名 `nbook-<name>`；发布前把 `--publisher` 的缺省值 `my` 换成自己的发布者，并加上许可证。

### 3.2 模板：`plugin-sdk/template/`

- `README.md` 改成插件自己的 README 骨架：开头一段说明插件做什么，然后是“安装”（t03 合入前只写“从 Release 下载并解压后安装”，合入后补 GitHub 安装命令）、“开发”（`nbooke dev`、`bun run build`、`bun run typecheck`）和“许可”。作者文档的入口放在“开发”一节末尾。
- `_gitignore` 加 `.nbook-dev/`。
- `_package.json` 的脚本：`dev` 从 `nbooke build --clean --dev` 改成 `nbooke dev`，另加 `build:dev`，保留原来的单次开发构建。
- 不生成 LICENSE：许可证要作者自己选；插件规范写明必须有，`create` 的提示里也提醒。
- S4 加 `.github/workflows/release.yml`（待第 0 节第 6 条确认）：推 `v*` tag 时依次运行 setup-bun、`bun install --frozen-lockfile`、`bun run build`、`nbooke pack`，再按 t03 定的附件名上传到这个 tag 的 Release。工作流在执行前先核对 tag 和 `package.json` 的 `version` 一致。

### 3.3 开发循环：`plugin-sdk/dev.ts`（新）、`plugin-sdk/cli.ts`

`nbooke dev [作者目录] [--state-root <目录>] [--no-open]`，开发状态根缺省是 `<作者目录>/.nbook-dev`。

1. 开始前运行 `nbook --version` 取版本。找不到 `nbook` 时以 1 退出，提示用 `bun add -g @notnotype/neuro-book` 安装；版本与 SDK 不同时只警告，兼容与否由安装时的 `engines` 检查决定。
2. 构建：调用 `buildPlugin`，`dev: {now}`，`clean: true`。失败时打印问题，然后继续监视，不退出。
3. 安装：运行 `nbook plugin install <dist> --yes --json --state-root <根>`。开发状态根里每次都是升级，所以带 `--yes`。安装失败时打印失败码和说明。
4. 第一次安装后，用 `nbook plugin list --json` 的 `running` 判断开发状态根上有没有实例。没有就以子进程运行 `nbook start --state-root <根>`（stdio 继承，第一次运行时打开浏览器）；有就直接用它。
5. 之后每次安装成功，运行 `nbook restart --state-root <根> --json`，不带 `--yes`：
   - 得到 `confirmation-required`（有工作在跑）：打印正在跑的工作，提示“没有重启；到插件页点立即重启”。
   - 得到 `restart-unavailable`：提示手动重启。
   - 这两种情况都不让 `nbooke dev` 退出。开发循环不能悄悄打断正在跑的 Agent。
6. 监视作者目录，排除 `dist/`、`node_modules/`、`.nbook-dev/`、`.git/`；去抖 200 毫秒；构建、安装、重启这一轮还没走完时又有改动，等这一轮结束后只再跑一轮。
7. Ctrl-C：停止监视。如果实例是 `nbooke dev` 自己起的，等子进程有序停止后再退出（同一前台进程组，子进程自己会收到 SIGINT，t02 3.7）；用的是已有实例时不去碰它。

不变量：`nbooke dev` 不直接读写状态根，所有对状态根的操作都经 `nbook` 命令行，保证插件页和命令行看到的是同一份登记表和同一套失败码。

### 3.4 `nbook restart`：`src/cli/restart.ts`（新）、`src/server/start.ts`、`src/server/instance.ts`

- 命令：`nbook restart [--yes]`，加上全局选项。
  1. 先查状态根上的实例。没有实例：以 1 退出，码 `no-instance`。没有应答或版本不同：沿用 `start` 的码（`instance-unresponsive`、`version-mismatch`）。开发服务的实例照常处理，见下一条。
  2. 没有 `--yes` 时取 `GET <url>/api/runtime/work`。有工作在跑：以 2 退出，码 `confirmation-required`，结果对象带上 `work`。
  3. 经认领套接字发 `{"type":"restart"}`。服务端的处理器同步核对 `restartable`：可以重启时调用 t02 的 `serverRestartKey.request({force: true})`，不等它完成，同步应答 `{ok: true}`；否则应答 `restart-unavailable`。这个 `request` 本来就把停止推迟到下一轮事件循环，处理器“同步应答”的约束（`nb-host` 的 `claim.ts`）不受影响。
  4. 最多等 60 秒，直到状态根上出现一个就绪、而且 pid 不同的实例，然后打印新地址，以 0 退出。超时以 1 退出，码 `restart-timeout`。
- 处理器在 `src/server/start.ts` 装配时登记，开发服务的后端也登记。t02 让开发后端遇到 77 就重启，所以对开发服务的状态根同样能用 `bun src/cli/main.ts --state-root .dev-state restart`。因此 `restart` 不拒绝开发服务实例。
- 第 2 步和第 3 步之间有一个空档：刚查完工作，新的工作又开始了。这个空档可以接受：插件页的流程有同样的空档，而且已打开的窗口还有 t02 3.4 的“取回未保存正文”页兜底。

### 3.5 示例：`plugin-sdk/examples/`

保留全部 12 个示例，不合并也不新增，理由见第 0 节第 2、3 条，且符合示例 README 的“示例在精不在多”。要改的只有教学注释和文档：

- `plugins/clock/shared/contracts.ts` 是所有示例“插件的身份”注释都指向的那一处，在这里加一段：id 的两段从哪里来、`name` 不带 `nbook-`、仓库名带。注释照教学写法：讲做什么、为什么、不这样会怎样，并链接到插件规范。
- `examples/README.md` 的“外部插件”一节：装示例的第 2、3 步改用开发循环，或者说明仓库内的做法（`bun src/cli/main.ts --state-root .dev-state plugin install …` 加 `restart`）；另加一句说明示例目录不带 `nbook-` 前缀的原因。
- 发布者 `example` 保留，插件规范里把它和 `my`、`local`（主题编辑器导出时用）一起列为“只在本机或示例里用、不要发布”的发布者。

如果开发者要求改名，涉及的引用如下（不含 `.agents` 历史记录 29 个文件、`docs/archived` 和旧应用）。统计命令：对 12 个目录名 grep `examples/(plugins|external)/<名>`、`../plugins/<名>`、`../../<名>/`、`buildExample("<名>")`、`join(…, "external", "<名>")` 以及名字列表，去重后共 41 个文件、137 行：

- 示例内部（84 行）：`examples/README.md` 23；场景 `01` 6、`02` 3、`03` 4、`04` 3、`05` 5、`06` 6、`07` 8、`08` 7、`09` 2、`10` 4；示例之间的引用：`counter`、`file-menu`×3、`focus`×2、`menu`、`notes`×2、`scene-clock`、`skill-pack`、`snippets`、`word-stats` 的 `shared/contracts.ts` 或 `backend/plugin.ts`，共 13 行。
- SDK 与构建（14 行）：`plugin-sdk/README.md` 4、`build-plugin.test.ts` 5、`external-examples.test.ts` 3（名字列表与 `example.${name}` 拼 id，改名后目录名和 id 对不上，要改成两列）、`pack.test.ts` 1、`third-party-text.dom.test.ts` 1。
- 应用与配置（28 行）：`src/architecture.test.ts` 14、`src/convention-keys.test.ts` 10、Lab `src/plugins/settings/web/lab/SampleSnippetsPage.vue` 1、`src/plugins/workbench/package-io.ts` 与 `package-io.test.ts` 各 1；`tsconfig.web.json` 1。
- e2e（8 行）：`plugin-code.e2e.ts` 3、`plugins.e2e.ts` 2、`app-package.e2e.ts` 1、`themes.e2e.ts` 1、`agent-conversation.e2e.ts` 1。
- Spec（3 行）：`settings/settings-window.md`、`theme/editor.md`、`theme/skins.md`。

插件 id（`example.clock` 等）不受约定影响，所以引用 id 的 61 个文件不在这份清单里。

### 3.6 插件规范：`plugin-sdk/GUIDELINES.md`（新）、`plugin-sdk/pack.ts`

每一条都标出由谁检查：构建、安装、市场（以后）或者只是约定。产品已有规则的，链接到 Spec，不在这里复述。

1. **命名**：仓库名和 npm 包名用 `nbook-<名字>`；`name` 不带前缀；发布者用稳定的身份（例如 GitHub 用户名或组织名的小写），发布后 id 不能再改，改了就是另一个插件；保留的发布者有 `nbook`、`runtime`，本机和示例用的有 `my`、`example`、`local`。
2. **目录结构**：模板的布局；锁文件要提交，`dist/` 不提交。GitHub 以外的 git 服务按 t03 定的布局提交构建产物。
3. **清单字段**：必须写的和建议写的（`description`、显示名、`license`，以及 t03 加的 `repository`）、`engines.neurobook` 什么时候需要收窄、`pluginVersions`。
4. **版本与兼容**：semver 对插件意味着什么（别的插件依赖的远程合同、服务键、设置项、公开键或者数据格式发生不兼容的变化时提升主版本号）；同一版本号不能重发（市场索引里记着 sha256）；开发版本不能发布；`package.json` 和 `definePlugin` 要一起改。
5. **发布物**：链接到 t03 的打包 Spec。
6. **README 与许可**：README 要写清插件做什么、在哪里运行、会访问网络或写哪些文件、怎么安装；必须有 LICENSE，`license` 用 SPDX 写法。
7. **安全与隐私**：插件是完全信任的，这一点要讲清楚。具体要求：
   - 不经用户操作并在 README 里说明，不能把作品内容发出本机。
   - 遥测要用户主动打开。
   - 运行时不下载代码来执行（审核和 sha256 都覆盖不到）。
   - 密钥只写进用户层设置，不写进作品的 `.nbook/settings.json`：它在书的目录里，可能被用户提交到 git。
   - 写书里的文件经 `/files`。
   - 插件发网络请求现在不经应用的代理和镜像，要在 README 里说明。
8. **上架要求（预留）**：列出 t04 和 w00037 以后要检查的项，标明“市场上线前不检查”。

README 的改动：“前置条件”的重启说法改为 t02 之后的说法；“开发循环”改写成 `nbooke dev`；“发布”缩成步骤，规则指向插件规范；开头的附表列表加上插件规范。

`pack.ts`：把 `AUTHOR_README` 换成作者文档列表 `["README.md", "GUIDELINES.md"]`，逐份改写链接；指向同一列表里另一份文档的链接保留原样，其余仍按现在的规则处理。打包文件列表加 `GUIDELINES.md`；`docs://builtin/sdk/` 跟着就有这份文档。

### 3.7 与 t03、t04 的衔接（交给它们的计划，t05 不设计）

- 清单的 `repository`（安装确认框要用，插件规范也要求写）在 t03 的格式里定义，构建预设从作者的 `package.json` 读取。
- GitHub 安装不要从仓库名推断插件 id：id 只从清单来。
- 建议 `nbooke pack` 遇到发布者 `my`、`example`、`local` 时警告。
- t05 的 S4 在 t03 合入后才写“发布到 GitHub”，S5 在 t04 合入后才写“上架市场”。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `runtime/plugin-api.md` 的“作者工具” | `create` 去掉 `nbook-` 前缀；构建对 `nbook-` 开头的 name 给警告；新增 `nbooke dev` 及其验收场景 |
| `runtime/cli.md` | `restart` 子命令、码 `no-instance`、`restart-timeout`，`confirmation-required` 带 `work`；新增验收场景 |
| `runtime/server-host.md` 的“实例认领” | 附加请求类型 `restart` |
| `agent/resources.md` 输出 8 | 作者文档有 README 和插件规范两份 |
| `plugin-sdk/README.md`、`GUIDELINES.md`、`template/README.md`、`examples/README.md` | 见 3.2、3.5、3.6 |
| Work README | 后续加入第 0 节第 3、7 条 |

## 5. 切片

代码在 Work 分支的 worktree 上提交，Spec 在主工作区 master 上用 `git commit -- <路径>` 提交。

1. **S1 命名与模板**（3.1、3.2 中不依赖 t03 的部分）。可以马上开始。验证：`bun test plugin-sdk/template.test.ts plugin-sdk/build-plugin.test.ts`，`bun run test:affected --typecheck`。
2. **S2 插件规范与 README**（3.6 中不依赖 t03、t04 的部分，3.5 的注释与 README）。验证：`bun test plugin-sdk/pack.test.ts src/plugins/agent/resources.test.ts`，`bun test plugin-sdk/examples`，`bun run governance:check`。
3. **S3 开发循环**（3.3、3.4）。等 t02 合入后开始。验证：`bun test src/cli/cli.test.ts plugin-sdk/dev.test.ts`，以及 S3 自己的手动走查（第 7 节）。
4. **S4 发布到 GitHub**：t03 合入后，补模板的发布工作流、README 的“发布”、插件规范第 2、3、5 条。验证：`template.test.ts`（工作流 YAML 能解析，引用的脚本存在）。
5. **S5 上架市场**：t04 合入后，补插件规范第 8 条和 README 的一节。只改文档。
6. **收口**：审查（快速审查，Sonnet；S3 动了认领和跨进程，审查说明里点明这一点），然后跑第 7 节的 e2e 和 `release:smoke`。

## 6. 验收映射

Spec 条目号在写进 Spec 时定，这里先按行为列：

| 行为 | 覆盖 |
|---|---|
| `create nbook-tts` 得到 `my.tts`；`--name` 照原样；已有 `package.json` 的 `name: nbook-x` 时去掉前缀 | `template.test.ts` |
| 构建时 `name` 以 `nbook-` 开头给警告、退出码 0 | `build-plugin.test.ts` |
| SDK 包和 `docs://builtin/sdk/` 里有插件规范，链接都能打开 | `pack.test.ts`、`resources.test.ts` |
| `restart`：没有实例时 `no-instance`；有工作在跑时以 2 退出并列出工作；`--yes` 时重启，pid 换了、端口不变；实例不可重启时 `restart-unavailable` | `src/cli/cli.test.ts`（真实进程；构建步骤提成共用的测试支持，dev.test 也用） |
| `nbooke dev`：第一次运行就构建、安装并起实例；改动源文件后登记表里是新的开发版本、实例换了 pid；构建失败时继续监视；有工作在跑时不重启；Ctrl-C 后自己起的实例也停了 | `plugin-sdk/dev.test.ts`（生成的 SDK 包、真实的 `nbook`，经 PATH 上的包装脚本调用） |
| 端到端：仓库外 `create`、`build`、安装、重启 | 已有的 `e2e/plugin-authoring.e2e.ts`，模板改动后重跑 |

## 7. 验证

- 合入前要跑的 e2e：`plugin-authoring.e2e.ts`、`app-package.e2e.ts`，共 2 个文件，开工前先在起点上各跑一遍作为基线。实施中只在模板改动后重跑 `plugin-authoring.e2e.ts`。
- `release:smoke` 在收口时跑一次（工作树要干净）：模板和随包文档都改了，用户实际走的 `bunx -p … nbooke create` 只有它覆盖到。
- 手动走查（S3）：在仓库外用 `create` 生成一个插件，运行 `nbooke dev`，改视图的文字，看窗口自动重新加载并显示新文字；再开一个 Agent 会话让它跑着，再改一次，看到“没有重启”的提示。截图用亮色。
- 留下的未验证边界：Windows 上 `fs.watch` 的递归监视和 Ctrl-C 只做代码核对；发布工作流只核对 YAML 和它引用的命令，不在 GitHub 上真跑（S4 交开发者在真实仓库上试一次）。

## 8. 测试分工

不派 e2e 子代理：没有新的 e2e 文件。

## 9. 不做与风险

- 不做：作者测试替身、`create --with-server`、`nbook-tts` 以及它需要的三项接口、npm 安装来源、热插拔、为仓库内的示例做 `dev:example` 命令。
- 风险：`nbooke dev` 依赖 PATH 上的 `nbook`，版本可能和 SDK 不一样。只给警告，由安装时的 `engines` 检查兜底。
- 风险：S3 依赖 t02 的 `serverRestartKey` 和 `nbook start` 父子进程的合同；t02 实施中改了这些，S3 照着改。用 dev.test 的真实进程（真实的 `nbook start` 监管与 77 退出）兜底，不用替身。
- 风险：插件规范第 7 条“网络请求不经出口”是现状描述；以后给插件开放网络出口时要同步修改这一条。
