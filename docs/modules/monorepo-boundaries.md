# Monorepo Module 边界与迁移规范

## 目的

NeuroBook 以一个 monorepo 维护应用、共享合同与可独立维护的包。`Module` 是逻辑所有权和依赖边界，不等于当前目录，也不要求每个 Module 立即成为 npm 包。

本分支按 [NeuroBook v2：并排重建应用](../proposals/neuro-book-v2-rebuild.md) 从零重建应用：新应用位于 `packages/neuro-book`，旧应用改名为 `packages/neuro-book-legacy`，只作代码与行为参照。根只保留 workspace 编排与治理入口；交付链（打包、发布、安装、Manager、桌面版）已在本分支删除；新应用现在发构建产物的 npm 包、带 `nbook` 命令（[ADR 0033](../adr/0033-app-delivered-as-built-npm-package.md)），目录包、桌面壳、后台运行与服务器部署另行设计。六个自治项目位于对应 `packages/*`，各自保留项目 docs、legacy Task 记录、状态和专属 `AGENTS.md`，默认继承根治理规则；current Work/Task 统一位于根 `.agents/works/`。

## 当前布局

| 边界 | 当前真相源 | 当前入口或消费方 | 当前状态 |
| --- | --- | --- | --- |
| 新应用 | `packages/neuro-book` | 后端进程入口 `src/server/main.ts`，命令行 `src/cli/main.ts`（`nbook`，[`runtime.cli`](../specs/runtime/cli.md)），前端入口 `src/web/main.ts`，开发命令 `bun run dev`；npm 包由 `bun run build:app-package` 生成；验证命令见包内 [`AGENTS.md`](../../packages/neuro-book/AGENTS.md) | 已有应用骨架：后端宿主、开发监督进程、浏览器宿主与空工作台；前端基础（vue-router、Tailwind v4、nb-ui、Vitest 组件测试）与只在开发模式加载的 Component Lab（`/lab`）已加入；工作台外壳、命令与布局随后续步骤加入。第三方插件的通用管理（安装、登记、装载、构建预设）在 `src/plugin-platform/`，只依赖内核与列名的通用件、由应用的平台档案配置，不引用内置插件与 NeuroBook 的合同，出现第二个需要第三方插件的应用时搬成包（[ADR 0045](../adr/0045-shared-host-packages-for-second-app.md) 修订了 0030 的搬包条件）；两端宿主、模型服务与加锁替换中与应用无关的部分已抽成 `nb-host`、`nb-models`、`nb-file-lock`，应用只做装配；插件作者的公开 API 只经 `src/sdk/`；作者材料（作者命令、模板、作者文档、示例插件、打包出 SDK tarball）在 `plugin-sdk/`，产品代码不引用它。这几条由架构测试守住（[ADR 0030](../adr/0030-plugin-platform-layering.md)） |
| Cosmos 工作台 | `packages/cosmos` | 后端进程入口 `src/server/main.ts`，开发命令 `bun run dev`（端口段 4600/4601），前端入口 `src/web/main.ts`；验证命令见包内 [`AGENTS.md`](../../packages/cosmos/AGENTS.md) | w00068 新建，`private`；与 `packages/neuro-book` 并排的全栈个人情报工作台应用，消费 `nb-host`、`nb-runtime`、`nb-models`、`nb-harness`、`nb-workflow`、`nb-file-lock`、`nb-flock` 与 `nb-ui`/`nb-layout`/`nb-agent-ui`/`nb-markdown` 的公开导出；不依赖 `@notnotype/neuro-book` 或 `@notnotype/neuro-book-legacy`，不导入 `#scripts/*` |
| 内核 | `packages/nb-runtime` | 新应用的后端与浏览器宿主（第 3 步起） | 运行时依赖只有 TypeBox，每个机制一个子路径入口；与应用无关，应用的名字（清单的引擎键、保留的发布者）由宿主以平台档案传入（[ADR 0030](../adr/0030-plugin-platform-layering.md)）；行为合同见 `docs/specs/runtime/` 的 lifecycle、services、plugins、application、diagnostics；典型用法见应用包的示例插件 [`packages/neuro-book/plugin-sdk/examples/`](../../packages/neuro-book/plugin-sdk/examples/README.md) |
| 旧应用 | `packages/neuro-book-legacy` | 只读参照 | 依赖照装，不参加类型检查、测试与治理检查；包内含 w00017 阶段 1 的内核与宿主实现、ADR 0001–0021、legacy `.agents/tasks/` |
| Workspace 自治包 | `packages/nb-history/`、`nb-memory/`、`nb-ui/` | 各包公开 exports、包内测试和应用消费者 | 各包独立 owner |
| 工作流引擎 | `packages/nb-workflow/` | 引擎（`.`，只用 `node:` 内置模块，可选 `typescript`）、零 `node:*`/`bun:*` 跨端通用协议（`./protocol`）与 SQLite 持久化（`./bun-sqlite`，只在 Bun 里用；库由宿主打开，可以和宿主自己的表共用）；在包内运行 `bun test` | 自治包，`private`，没有运行时的工作区依赖；使用方是 `packages/cosmos` 与新应用的 `nbook.workflow`（[`workflow/host.md`](../specs/workflow/host.md)）；主入口不引用 `./bun-sqlite`，`./protocol` 为零平台依赖单向叶子模块，均由包内测试与 `architecture.test.ts` 检查；重试、时限、费用、回答校验与启动时的恢复归宿主 |
| 工作流运行视图 | `packages/nb-workflow-ui/` | 核心（`.`，纯 TS：拓扑布局、循环折叠、因果路径、时间线、步进；只用 `@notnotype/nb-workflow/protocol` 的类型）与 Vue 渲染层（`./vue`，只依赖 nb-ui 与核心）；验证命令见包内 [`AGENTS.md`](../../packages/nb-workflow-ui/AGENTS.md) | `private`，不发布；不发请求、不认识任何具体流程，正文对照、采用按钮这类领域内容由宿主经插槽给；使用方是新应用的 `nbook.workflow` 与 `nbook.writing`；行为合同见 [`ui/workflow-view.md`](../specs/ui/workflow-view.md) |
| Schema 表单 | `packages/nb-form/` | 核心（`.`，只依赖 TypeBox）与 Vue 渲染层（`./vue`，依赖 nb-ui）；`nb-ui`、`vue` 是 `./vue` 的可选 peer；验证命令见包内 [`AGENTS.md`](../../packages/nb-form/AGENTS.md) | w00027 t07 新建；应用与 dev-panel 都可以用，nb-harness 只用核心；不依赖应用包；行为合同见 [`ui/forms.md`](../specs/ui/forms.md) |
| 布局工具 | `packages/nb-layout/` | 核心（`.`，不依赖任何包：布局树、尺寸求解器、落点几何、拖动手势）与 Vue 层（`./vue`，只依赖 `vue` 与 `tabbable`：分隔条、渲染器、拖放反馈、拖动会话与落点登记；主题经 `--nb-layout-*` 变量、由 nb-ui 的 `tokens.css` 桥接，文字经 `./text` 的注入点）；验证命令见包内 [`AGENTS.md`](../../packages/nb-layout/AGENTS.md) | w00026 t04 从 nb-ui 拆出（[ADR 0044](../adr/0044-workbench-single-layout-tree.md)）；nb-ui 不依赖也不重导出它；nb-story、dev-panel 的分栏也用它（w00026 t14 从 nb-ui 冻结的那一份迁来，那一份已删）；工作台的布局文档在 nb-workbench-layout；做成通用布局库前 `private`（[ADR 0054](../adr/0054-nb-layout-general-library.md)）；行为合同见 [`ui/nested-grid.md`](../specs/ui/nested-grid.md) |
| 工作台布局层 | `packages/nb-workbench-layout/` | 核心（`.`，只经公开入口用 nb-layout：布局文档、投影到布局树、落点规则）与 Vue 层（`./vue`，依赖 nb-ui：标签条）；验证命令见包内 [`AGENTS.md`](../../packages/nb-workbench-layout/AGENTS.md) | w00026 t33 从 nb-layout 拆出（[ADR 0054](../adr/0054-nb-layout-general-library.md)）；`private`，许可证同仓库；行为合同见 [`ui/workbench-layout.md`](../specs/ui/workbench-layout.md) |
| 共用树 | `packages/nb-tree/` | 核心（`.`，不依赖任何包：行的结构字段、虚拟窗口、选择、按键导航、按字母跳转、缩进几何、动画预告）与 Vue 层（`./vue`，依赖 nb-ui 与 nb-layout 的拖动会话：`VirtualTree`）；验证命令见包内 [`AGENTS.md`](../../packages/nb-tree/AGENTS.md) | w00039 t50 从资源管理器的树抽出，资源管理器与设定树共用；`private`；行的内容、落点规则与树外落点归宿主；不放进 nb-ui 是因为 nb-ui 不依赖 nb-layout（上面布局工具一行）；行为合同见 [`ui/virtual-tree.md`](../specs/ui/virtual-tree.md) |
| Agent 对话视图 | `packages/nb-agent-ui/` | 核心（`.`，不依赖任何包，含内核适配器）与 Vue 渲染层（`./vue`，依赖 nb-ui 与 nb-layout 的分栏）；验证命令见包内 [`AGENTS.md`](../../packages/nb-agent-ui/AGENTS.md) | w00019 t10 新建；Markdown 显示与提示词编辑器由宿主注入（真实组件在 `nb-markdown`）；不依赖应用包；行为合同见 [`ui/agent-conversation-view.md`](../specs/ui/agent-conversation-view.md)，模型请求查看器 `AgentRequestTrace` 见 [`agent/request-trace.md`](../specs/agent/request-trace.md)（数据形状按结构声明，nb-harness 只是开发依赖，契约测试核对） |
| 章节阅读器 | `packages/nb-reader/` | 核心（`.`，纯 TS：分页、点击与滑动判定、快捷键、阅读偏好）与 Vue 渲染层（`./vue`，只依赖 nb-ui 与核心）；验证命令见包内 [`AGENTS.md`](../../packages/nb-reader/AGENTS.md) | w00062 t02 新建；小说站与应用的作者预览共用，不依赖站点包与应用包，不发请求；`private`，不发布（[ADR 0069](../adr/0069-nb-reader-shared-reader-package.md)）；行为合同见 [`site/novels.md`](../specs/site/novels.md) 输出 14 |
| Markdown 纯 TS 底座 | `packages/nb-markdown-core/` | 仅 `.`（运行时只引 `entities`，不引 `marked`：原样与行判据、属性编解码、侧翼、颜色白名单、内置方言声明与写作字数）与 `./marked`（`marked`、`marked-cjk-friendly`、`entities`：词法组装、原子遮罩、标签扫描与内置方言纯 TS 词法）；验证命令见包内 [`AGENTS.md`](../../packages/nb-markdown-core/AGENTS.md) | w00059 t02 抽出（[ADR 0066](../adr/0066-official-site-novels-content-and-comment-model.md) 决策 4）；零 Vue / TipTap / TypeBox / DOM / `node:*` / `bun:*` 依赖，随 `nb-markdown` / `nb-story` 列入源码发布清单（首发决定待按 ADR 0029 决策 6 追认）；供 `nb-markdown`、`nb-canon`、`neuro-book` 与官方小说站共用（注意：无损词法不保证批注保密，对外发布净化器须按白名单逐字段提取、未知单元/字段失败关闭并复扫 `<comment`） |
| Markdown | `packages/nb-markdown/` | 纯 TS 入口（`.`，只依赖 `entities`、`@notnotype/nb-ui/text` 与 `@notnotype/nb-markdown-core` 根入口；`./prompt-text` 守同样的规则，服务端认 `$` 标签用；`./marked` 保留对 `@notnotype/nb-markdown-core/marked` 的兼容再导出）、语言与编解码器（`./language`）、宿主接口与组件（`./host`、`./display`、`./chip`、`./prompt`、`./editor`，依赖 nb-ui 与 TipTap）；验证命令见包内 [`AGENTS.md`](../../packages/nb-markdown/AGENTS.md) | w00025 t16 从 `nbook.markdown` 抽出，w00059 t02 将纯 TS 判据与词法下沉至 `nb-markdown-core`；不依赖应用包与插件内核，链接目标的分类、语言与诊断由宿主经 `provideMarkdownHost` 给；`nbook.markdown` 是它的宿主之一（方言的贡献、作品文件的分类、编辑器控件留在插件）；行为合同见 [`ui/markdown-display.md`](../specs/ui/markdown-display.md)、[`ui/prompt-editor.md`](../specs/ui/prompt-editor.md)、[`workspace/markdown-dialect.md`](../specs/workspace/markdown-dialect.md) |
| Agent harness 重构 | `packages/nb-harness/` | 包内测试 | w00002 新建；`nb-harness` 是内核（`./kernel`）加宿主套件（`src/kit/`），NeuroBook、NeuroBot 与 nb-story 的内置问答共用，应用专有的地址、文字与 id 由宿主传入；根入口只剩宿主侧的模型与目录，会话运行时在 `./kernel`；依赖 `nb-form` 的核心与 `nb-flock`（会话日志的单写者锁），不依赖应用包与 `nb-runtime` |
| 已停更的旧 harness 配套包 | `packages/nb-profile/`、`nb-session/` | 不再维护 | w00047 t01 起没有任何使用方（nb-story 的问答与 nb-agent-ui 的适配器都已换成 nb-harness 新内核）；README 顶部标“停更”，代码留着不删；仍在 `scripts/release/packages.ts` 的发布清单里，待授权远端弃用后一并移出 |
| 通用基础包 | `packages/owned-process/`、`file-snapshot-cache/`、`neuro-book-test-support/`、`neuro-book-contracts/` | 各包公开 exports | `neuro-book-contracts` 的交付链出口不再维护，旧应用退出时一并清理 |
| 开发工具 | `packages/dev-panel/` | `nbdev` 命令行（用户级 shim 指向主工作区）、开发者面板、根 `scripts/ci/dev-panel-records.test.ts` | 开发工具，不是产品功能：不进产品与发布产物；不依赖应用包、不导入根 `scripts/`；读写主工作区的 `.agents/works/` 与 `.local/agent/` |
| 剧情图谱 | `packages/nb-story/` | `nbstory` 命令行、`nbstory serve` 的独立服务与网页查看器、给外部 Agent 的 Skill；验证命令见包内 [`AGENTS.md`](../../packages/nb-story/AGENTS.md) | w00024 新建，单独使用；作为 npm 包发布，连同依赖的 8 个工作区包（nb-ui、nb-agent-ui、nb-form、nb-markdown-core、nb-markdown、nb-harness、nb-runtime、nb-flock；源码发布依据见 [ADR 0029](../adr/0029-workspace-packages-publish-source-to-npm.md)、[ADR 0052](../adr/0052-non-stale-file-lock-package.md)，`nb-markdown-core` 抽包见 [ADR 0066](../adr/0066-official-site-novels-content-and-comment-model.md) 决策 4、首发决定待按 ADR 0029 决策 6 追认）；依赖 `nb-runtime` 的 `./remote`、`nb-ui`，书库、导入与问答配置的锁依赖 `nb-flock`，内置问答另依赖 `nb-harness`（不再依赖 `nb-profile`、`nb-session`），网页的问答页与设置页另依赖 `nb-agent-ui`、`nb-markdown`、`nb-form`（只进前端构建）；网页只引本包不碰 node 的 `src/contract/`，不引核心库与问答引擎；不依赖应用包与 `nb-memory`；行为合同见 `docs/specs/story/` |
| 世界引擎内核 | `packages/nb-canon/` | 作者视角的世界引擎：条目、剧情变更与修订的模型与计算、渲染与带值写法、世界服务的语义；验证命令见包内 [`AGENTS.md`](../../packages/nb-canon/AGENTS.md) | w00039 新建；主入口不引用 `node:*`，但带着 MDX 解析链，浏览器代码在运行时只引 `./schema`（Vite 开发模式下主入口的依赖加载不了，应用的 `src/architecture.test.ts` 检查）；`./schema` 只有 schema、Component 声明校验与值的显示文字（只依赖 TypeBox）；`./node` 是只在 Bun 里用的分段日志存储与世界服务；`./sample` 是星瑕样本与换成写入请求的转换，只给测试与生成样本作品的脚本用（Bun、Node）；运行时只依赖 TypeBox、MDX 解析链（micromark 及其扩展、acorn）与 `@notnotype/nb-time`；不依赖应用包；由应用的 canon 插件接存储、服务与界面；行为合同见 `docs/specs/canon/` |
| 故事时间 | `packages/nb-time/` | 历法、时间说法、时间约束网络（范围、依据、打架）、查询与按历法格式化；验证命令见包内 [`AGENTS.md`](../../packages/nb-time/AGENTS.md) | w00039 新建；没有运行时依赖、前后端共用，不引用 `node:*`；nb-canon 用它给剧情变更算时间，nb-story 用同一个包；行为合同见 `docs/specs/canon/time.md` |
| 酒馆卡读取 | `packages/nb-tavern-card/` | 读 PNG 与 JSON 的角色卡、世界书：归一、清洗动态成分、报告、按触发词挑设定；验证命令见包内 [`AGENTS.md`](../../packages/nb-tavern-card/AGENTS.md) | w00071 新建；纯函数、没有运行时依赖，不引用 `node:*`；使用方是应用的 `nbook.roleplay`；行为合同见 [`roleplay.card-import`](../specs/roleplay/card-import.md) |
| 扫榜情报核心 | `packages/nb-radar/` | 根入口 `.`（后端纯 TS：开放式 `RadarSourceRegistry`、直连 HTTP/`node:tls` 与原生 WebSocket Chrome CDP 双模适配器、手动快照解析、零原生依赖番茄 WOFF1 CFF 与起点 TTF 反爬字体解码、番茄与起点提供方、确定性统计聚合、入库级零 PII 脱敏与 `nb-stylelab-corpus-v1` 语料导出）、纯合同 `./contracts`（只依赖 TypeBox，零 `node:*`/`bun:*`，前后端共用：开放 `PlatformId`、`MetricDescriptor`、`PlatformCapabilities` 与 DTO）与 SQLite 仓储 `./bun-sqlite`（只在 Bun 后端使用：WAL 时序与语料库、`@notnotype/nb-flock` 单写者锁）；验证命令见包内 [`AGENTS.md`](../../packages/nb-radar/AGENTS.md) | `private`；运行时只依赖 TypeBox 与 `@notnotype/nb-flock`（仅 `./bun-sqlite` 使用）；不依赖 `@notnotype/neuro-book`、`@notnotype/neuro-book-legacy` 或根 `scripts/`；使用方是应用的内置插件 `nbook.radar`（仅设 `server` 与 `browser` 入口，数据全部落在 `<StateRoot>/radar/`，不碰作品 `.nbook/`），并可供 `packages/cosmos` 与离线语料工具直接复用；行为合同见 [`radar.data-layer`](../specs/radar/data-layer.md)、[`radar.corpus`](../specs/radar/content-comments-and-corpus.md)、[`radar.analytics`](../specs/radar/analytics-and-tools.md) |
| 文件锁 | `packages/nb-file-lock/` | 跨进程锁 `holdLock` 与加锁替换 `replaceLocked`；验证命令见包内 [`AGENTS.md`](../../packages/nb-file-lock/AGENTS.md) | w00043 新建，`private`；只有 `.` 一个入口、只在 Bun 进程里用；工作区里只有它直接依赖 `proper-lockfile`（4.1.2，补丁按“包名@版本”生效），锁的过期参数只此一份；与应用无关，不依赖应用包（[ADR 0045](../adr/0045-shared-host-packages-for-second-app.md)）；不判旧、持有到进程结束的锁在 `nb-flock`，两者怎么选见 [ADR 0052](../adr/0052-non-stale-file-lock-package.md) |
| 不判旧的文件锁 | `packages/nb-flock/` | 进程级独占锁 `tryLock`（`flock`、`LockFileEx`，进程怎样结束锁都由系统放掉）；验证命令见包内 [`AGENTS.md`](../../packages/nb-flock/AGENTS.md) | w00043 t12 新建，随 nb-story 发布到 npm；只有 `.` 一个入口、只在 Bun 里用；只导入 `bun:ffi` 与 `node:` 内置模块，没有运行时依赖；使用者是 nb-harness 的会话日志、nb-story 的书库、导入与问答配置、应用的 Skill 安装；与按过期判旧的 `nb-file-lock` 怎么选见 [ADR 0052](../adr/0052-non-stale-file-lock-package.md) |
| 插件分发的共用格式 | `packages/nb-plugin-format/` | 签名文件的 `./format`、`./signature`，两端可用的 `./package`、`./marketplace`、`./neurobook`，只给后端的 `./fetch`、`./archive`、`./manifest-file`、`./github`（各自的内容见包内 `AGENTS.md`）；验证命令见包内 [`AGENTS.md`](../../packages/nb-plugin-format/AGENTS.md) | w00065 新建，`private`，由使用方打进各自的产物；使用者是应用的插件平台与 `nbooke`，以及官方市场服务端 `nb-site-market`；不导入应用包（[ADR 0071](../adr/0071-official-plugin-market-artifacts-and-signed-index.md)） |
| 两端宿主 | `packages/nb-host/` | 只监听回环、`Host` 与 `Origin` 核对、状态根认领、内核 RPC 端口、服务端进程的启动与停止 `startHostServer`、HTTP 与诊断两个宿主插件、浏览器一侧的内核实例与断线重连；验证命令见包内 [`AGENTS.md`](../../packages/nb-host/AGENTS.md) | w00043 新建，`private`；子路径 `./server`（Bun）、`./http/contracts`、`./socket`（不限）、`./web`（浏览器，只导入内核子路径与 TypeBox）、`./testing`（只给测试）；依赖 `nb-runtime`、`nb-file-lock`、Hono；应用名、产品名、插件 id、环境变量与端口缺省都由应用传入，不依赖应用包；行为合同见 `docs/specs/runtime/server-host.md`、`browser-host.md`（[ADR 0045](../adr/0045-shared-host-packages-for-second-app.md)） |
| 模型服务 | `packages/nb-models/` | 服务商与角色的配置形状、内置角色、设置页的远程合同定义、选择顺序与服务核心；验证命令见包内 [`AGENTS.md`](../../packages/nb-models/AGENTS.md) | w00043 新建，`private`；子路径 `./config`、`./contract`（不限，设置页用）、`./core`（Bun）、`./testing`（只给测试）；依赖 `nb-runtime`、`nb-harness`（只取 `kit/shapes`、`models` 与类型），合同 id、服务键与设置存储由应用给，不依赖应用包；行为合同见 `docs/specs/models/service.md`（[ADR 0045](../adr/0045-shared-host-packages-for-second-app.md)） |
| 页面引导 | `packages/nb-page-agent/` | 让 Agent 看懂并引导一个网页：文字快照与引用、定位、截图、高亮说明框；验证命令见包内 [`AGENTS.md`](../../packages/nb-page-agent/AGENTS.md) | w00033 新建，`private`；入口 `.`（页面引擎，浏览器用）、`./api`（参数与返回的 TypeBox schema，不碰 DOM）、`./attrs`（稳定名 `nbTarget`，不碰 DOM）、`./capture`（按 DOM 重画的截图，第一次截图时才加载）；只管一个页面里的事，界面文字、主题与悬停显示由宿主给，不依赖应用包、`nb-runtime` 与 Vue；NeuroBook 的宿主是内置插件 `nbook.page-agent`，行为合同见 [`agent/page-agent.md`](../specs/agent/page-agent.md) |
| 官方站 | `packages/nb-site-identity-contract/`、`nb-site-telemetry-contract/`、`nb-site-feedback-contract/`、`nb-site-identity/`、`nb-site-telemetry/`、`nb-site-feedback/`、`nb-site-rate-limit/`、`nb-site-server/`、`nb-site-contract-tests/`、`nb-site-web/`、`nb-site-shell/`、`nb-site-novels-contract/`、`nb-site-novels/`、`nb-site-novels-web/`、`nb-site-market-web/`、`nb-site-bff/`、`nb-site-market-contract/`、`nb-site-market/` | 进程入口 `nb-site-server` 的命令行 `nb-site`，设了前端产物目录时也发前端的网页（[`site.operations`](../specs/site/operations.md) 输出 12）；合同测试起真实进程、只经 HTTP；验证命令与这些包共用的规则见 [`nb-site-server/AGENTS.md`](../../packages/nb-site-server/AGENTS.md) | w00037 新建，w00053 t04 加反馈模块、它的合同包与限流包，这些包都是 `private`；w00062 t01 加共用外壳包 `nb-site-shell`（顶栏、侧栏、切页过渡、品牌与外观菜单，建在 `nb-ui` 上，运行时依赖只有 `nb-ui`，`vue` 与 `vue-router` 是对等依赖），账号站前端 `nb-site-web`、小说站前端 `nb-site-novels-web` 与插件市场网页 `nb-site-market-web` 依赖它，小说站前端另依赖阅读器包 `nb-reader` 与 Markdown 的 `nb-markdown`、`nb-markdown-core`（作者写作台的富文本编辑器，按需加载、不进访客入口；w00062 t05），它自己的 `tests/boundary.test.ts` 列着全部许可的工作区包，入口与模块包不依赖它；市场网页（w00065 t04）的运行时工作区依赖只有 `nb-ui`、`nb-layout`（精选板的可排序列表，只取 `./vue`、`./style.css`、`./text`）、`nb-site-shell` 与市场合同包，同样由它自己的 `tests/boundary.test.ts` 检查，入口的 `src/architecture.test.ts` 检查它的运行时依赖只有 `nb-ui`，它自己的 `tests/boundary.test.ts` 检查导入方向；账号、统计、反馈、小说站、插件市场五个模块装在一个 Bun 进程里，按能拆成服务的边界写（[ADR 0059](../adr/0059-official-site-one-process-split-ready-modules.md)），每个模块一个 SQLite 文件（[ADR 0061](../adr/0061-official-site-sqlite-file-per-module.md)）；依赖方向：五个合同包运行时只依赖 TypeBox，限流包没有依赖，业务站点接账号站的共同部分在 `nb-site-bff`（只依赖账号合同包；w00065 t02），模块包只依赖自己的合同包（统计与反馈另依赖限流包；小说站另依赖账号合同包、限流包、`nb-site-bff`、`nb-markdown-core`；插件市场另依赖限流包、`nb-site-bff` 与 `nb-plugin-format`），入口依赖五个模块包、五个合同包与 `nb-flock`，另以开发依赖带上三个前端（只给镜像构建找前端产物，入口的 `src/` 不许导入它），合同测试运行时只依赖五个合同包，前端不依赖模块包与入口、只从合同包的 `./constants` 子路径取值，由入口的 `src/architecture.test.ts` 与合同测试、前端各自的 `boundary.test.ts` 检查；不依赖应用包；反方向上应用包的遥测插件运行时依赖统计合同包（窗口一侧只取 `./constants`），测试里以开发依赖用统计模块包的公开入口起写入口（w00053 t07）；问卷插件同样运行时依赖反馈合同包（窗口一侧只取 `./constants`）、测试里以开发依赖用反馈模块包起收件端（w00053 t04），`pack-app` 把合同包打进应用产物；行为合同见 `docs/specs/site/` |

所有 `packages/*` 默认继承根 Rule/Skill、临时根、安全和 Git 规则。包可以保留自己的 `AGENTS.md`、`docs/`、legacy `.agents/tasks/` 和 `PROJECT-STATUS.md`，但 current Work/Task 只在根 `.agents/works/` 创建；`AGENTS.md` 必须引用 `../../AGENTS.md`。`.agent/.local` 必须被忽略且不得跟踪，`.worktree` 只允许迁移期间短暂存在并在 checkpoint 前清理。linked worktree 统一位于主 checkout 的 `/.worktree/` 下，主 checkout 是唯一目录外例外。

跨包依赖必须通过 workspace package 名和声明版本进入公开入口，不深导入其它包的源码。

## Module 必须声明的合同

每个新 Module 或迁移中的 Module 在 Task/设计记录中至少声明：

1. **Owner**：谁拥有实现、持久化真相源、删除语义和失败恢复。
2. **Interface**：调用方能使用的类型、命令或 DTO；不把内部实现类型当作公开合同。
3. **依赖方向**：允许的运行时依赖、type-only 依赖、禁止的反向依赖和宿主 adapter。
4. **数据边界**：文件、SQLite、JSON、缓存、编译 artifact 和运行临时目录分别由谁创建、验证、清理。
5. **入口**：开发、生产启动和测试分别从哪里进入；不保留同义 fallback。
6. **验证**：Module focused tests、typecheck，以及需要真实进程、浏览器或 Provider 证据的集成门禁。
7. **迁移撤销点**：中间产物、旧入口、journal、marker 和失败时的保留/恢复规则。

没有 Owner、Interface 和验证命令的目录拆分只是文件搬家，不得作为 Module 迁移开始条件。

## 允许的依赖方向

```text
领域 Module / 稳定合同 / 内核
        ↑
内置插件（各自的后端、前端与共用合同）
        ↑
后端宿主 / 前端宿主
```

- UI、HTTP 路由和 CLI 负责解析输入、授权、错误映射和编排；领域 Module 负责业务规则和数据所有权。
- 插件之间只经内核登记的贡献点、服务、远程服务与命令协作；运行时只引用对方对外公开的合同模块（新应用里是 `shared/contracts.ts`：服务键、远程合同、贡献点 id、schema、配置定义），不 import 对方的实现（[ADR 0022](../adr/0022-extensible-platform-and-plugin-trust.md)、[ADR 0026](../adr/0026-plugin-definitions-as-constants.md)）。
- 根 `scripts/` 只保留跨 workspace 的治理与自动化；应用专属的 smoke、seed 与开发命令进入应用包。
- 应用与领域包不得依赖 `@notnotype/neuro-book-legacy`；从旧应用迁入的代码整理后进入新位置，不保留对旧路径的引用。
- 共享 DTO 或 verifier 只有在实际存在跨宿主复用且不会形成反向环时才下沉，不为“看起来干净”提前抽包。

## 物理迁移步骤

1. **冻结基线**：读取根规则、相关 Task、包规则和入口；记录当前工作树、生成物和未跟踪文件。不得 stash、prune、reset 或覆盖已有改动。
2. **绘制调用图**：用语言服务、测试配置、`package.json`、workflow 和脚本入口确认所有消费者。字符串搜索只能补充，不能替代符号引用和动态入口审计。
3. **先定 Interface**：为目标 Module 写输入/输出、错误、生命周期、数据所有权和依赖方向；公开合同变化先更新 Spec/ADR，再迁移实现。
4. **建立目标包骨架**：补齐 `package.json`、exports、tsconfig、测试配置和生成物边界。目标包不得通过相对路径偷读其它包或根 `node_modules`。
5. **单次迁移一个 Module**：先迁实现和测试，再迁所有调用方、配置（含 `.gitattributes` 中按路径写的规则）、workflow、文档和生成器。导入采用明确的目标入口；不保留旧路径 alias、deprecated re-export 或静默 fallback。
6. **隔离运行数据**：测试、验收、cache 和 scratch 使用 `NBOOK_AGENT_TEMP_ROOT` 及受控子目录；任何 fixture 不得写入仓库 `.agent/tmp/`、`.worktree/`、包级 `.worktree/` 或目标包源码树。
7. **完成验证后删除旧边界**：确认旧路径引用为零、目标包独立 typecheck/test 通过、集成门禁通过，再删除旧实现和旧入口。删除前保留 provenance 或 Task 证据。
8. **记录实际偏差**：Task 写明未运行的浏览器、真实 Provider 门禁和剩余风险；不要把 focused test 写成全仓或产品验收。

## 本轮不做的事情

- 不修改旧应用 `packages/neuro-book-legacy` 的代码；需要旧行为时读它，在新应用按 Spec 重写。
- 新应用只发 [ADR 0033](../adr/0033-app-delivered-as-built-npm-package.md) 的 npm 包（`scripts/pack-app.ts` 生成，源码包保持 `private`）；目录包、桌面壳、后台运行与服务器部署在各自的提案通过前不做，不恢复 Manager。工作区包发布到 npm 按 [ADR 0029](../adr/0029-workspace-packages-publish-source-to-npm.md)。
- 不新建 runtime contract 平行包、跨存储事务框架或跨语言生成层。
- 不以浏览器、真实 Provider 或数据迁移结果替代 Module focused verification。

## 结构变更的持续条件

- 根 workspace、新应用和所有现存包的依赖图无反向环；领域包不得依赖应用。
- 新应用的开发、生产启动与测试都从明确入口工作。
- 生成物不回写错误的 owner 根。
- focused Module tests、应用集成测试、typecheck 和必要的平台门禁均有真实命令和证据。
- Task、ADR、Spec、CI workflow 与回滚说明同步完成。

相关长期边界见根 [AGENTS.md](../../AGENTS.md)、[packages/AGENTS.md](../../packages/AGENTS.md) 与 [ADR 0023](../adr/0023-v2-frontend-backend-stack.md)。当前规范注册表继续以本文件为 Monorepo / Module 唯一正文，不创建 `docs/specs/architecture/monorepo-boundaries.md` 副本。
