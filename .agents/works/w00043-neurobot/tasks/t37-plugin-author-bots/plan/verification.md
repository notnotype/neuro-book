# w00043 t37 核实与发布调查（plan.md 的附件）

路径相对 `packages/neuro-book/`（简称 pkg），Spec 相对仓库根。计划正文只引用本文件的结论。

## 1. 对作者报告逐条核实（文件:行，基于主工作区 master 与标签 v0.19.2；草稿 1 时做）

| 编号 | 结论 | 依据 |
|---|---|---|
| F01 README 没有 bot 概念、SDK 无 `/bots` | 属实 | `grep -in bot plugin-sdk/README.md GUIDELINES.md examples/README.md` 零命中；src/sdk/entries.ts:17-42 无 bots；src/sdk/agent.ts 只转出 Profile、扩展、工具、Skill、evalObject、压缩方法 |
| F02 Spec 副本里“断链” | 部分不属实 | 链接没断：plugin-sdk/pack.ts:173-180 的 `specCopy` 把指向未随包文件的链接改写成“文字（仓库里的 `路径`）”（dist/plugin-sdk/specs/agent/contributions.md:61 可见）。属实的是目标没随包：包里 specs/ 只有 agent、runtime、settings、storage、theme、ui、workbench，没有 bots 与 harness |
| F03 README“测试业务逻辑”与现状不符 | 部分不属实 | plugin-sdk/README.md:396 说“SDK 还没有给作者的测试替身”，对第三方是对的：examples/scenarios 与 testing 不随包（pack.ts:13、376-378 的 SHIPPED_EXAMPLES 只有 plugins、external），且依赖 `nbook/...` 内部路径。问题只是没说“仓库里有示例场景但第三方用不了” |
| F04 附表在源码目录里没有 | 属实但无害 | plugin-sdk/ 下没有 docs/；README:5-9、492-498 写的是代码样式的路径不是链接，包里有（pack.ts:146-148 生成） |
| F05 按文档做不出 bot 预设与 Profile | 属实 | README 里 `defineProfile`、`defineExtension`、`slashCommands`、`on-request` 零命中；`agentProfile` 只在 :333 的模式一节出现；examples 里没有 Profile 与扩展示例（`defineProfile`、`defineExtension` 在 plugins 与 external 下零命中，`agentTool` 只在 word-stats） |
| F06 构建不带预设文件 | 属实 | plugin-sdk/build.ts:14 `CONTRIBUTION_BUILDS = [skillsBuild]`；src/plugin-platform/build/build-plugin.ts:755 只跑这些步骤；文件核对只在运行时 src/plugins/bots/backend/presets.ts:92-110 |
| F07 npm 的 0.19.2 与 master 同名不同内容 | 部分不属实 | npm `latest` 确为 0.19.2（本次 `npm view` 核对）；`slashCommands` 不在 v0.19.2（`git grep` 为空）属实。但贡献点 `bots.presets` 在 v0.19.2 已有（该标签的 bots.md:43、backend/presets.ts）。0.19.2 缺的是“从预设新建 bot”（该标签的 bots.md 输出 20 至 24 仍是 planned）、斜杠命令与 `bots/` 目录搬迁。结论“现在没有已发布版本能让用户用上第三方预设”成立，原因要改写 |
| F08 第三方没有测试工具 | 属实 | `agentWorld` 在 src/plugins/agent/testing/world.ts，导入 `nbook/plugins/*` 与 settingsWorld；不随包。`fakeEndpoint`（testing/endpoint.ts，156 行，零导入）是自包含的 |
| F09 写 Profile 没有作者文档 | 属实 | 同 F05；不写 `prompt` 时走缺省布局属实（docs/specs/bots/memory.md:122、nb-harness/src/kernel/api/profile.ts:65 `prompt?`），作者其实可以不抄内置的模板 |
| F10 斜杠命令返回值必须是界面效果 | 属实 | src/plugins/agent/web/session-host.ts:111-115 `SLASH_EFFECT`，:1941-1944 显示 `conversation.slash.failed`；SDK 类型 packages/nb-harness/src/kernel/api/slash.ts:76 `{value?: JsonValue}`；Spec conversation.md 输出 69 写“失败时说明带命令名与原因”，读不懂的效果只带命令名，与 Spec 不符 |
| F11 专属命令要三件事配合 | 属实 | `install: "on-request"` 只在 agent/contributions.md 的声明表与输出 26 露面；README:333 只讲 `nbook.agent.modes` 的引用 |
| F12 无效预设作者看不到、dev 不带预设文件 | 属实 | `bots.preset-invalid` 只走 report（presets.ts:72）；插件页的问题只来自内核目录的 `contribution.validation`（src/plugin-platform/shared/problems.ts:14-18），而 `presetsPoint.validate` 是纯函数（nb-runtime/src/plugins/contracts.ts:71-75 明写“只看这一条声明本身”），文件核对放不进去；安装摘要 src/cli/plugin.ts:216-225 与 plugin-status.ts:245-252 的类别里没有 bot 预设；`nbooke dev` 经 plugin-sdk/dev.ts:162 调同一个 `buildPlugin`，所以 F06 修好 dev 就跟着好 |
| F13 没有程序化建 bot、主动发话、周期任务的入口 | 属实 | dist/plugin-sdk/docs/exports.md 无 `agentKey`；src/sdk/*.ts 无 `botsContract`；docs/specs/bots/schedule.md `status: planned`，src/plugins 下无 schedule |
| F14 记忆种子 `alwaysLoad` 只在 Spec | 属实 | src/plugins/bots/backend/memory.ts:274；bots/memory.md |
| F15 假端点脚本用完后重复最后一条 | 不属实（与源码不符） | testing/endpoint.ts:93 `queue.shift() ?? "好"`：用完回“好”，不重复。作者看到的重复更像上一轮多排的回复没取走（e2e/support/agent-endpoint.ts 的 `/reset` 才清）。`.` 换成 `__` 的工具线名属实（nb-harness/src/kernel/api/tool-name.ts:19），README 没写 |
| F16 `nbooke create` 模板对只做声明的插件要大改 | 属实 | plugin-sdk/cli.ts:21 的 create 没有 kind；template 带侧栏视图与设置项 |
| F17 同预设建两个 bot 同名分不出 | 属实，不属本 Task | 产品取舍，记到计划的“不做” |

未复核：作者在真实应用里观察到的界面现象（预设单选只在多于一个可用预设时画、/proof 只在小禾的菜单里、`hostFeatures` 自动写入 `bots.presets`）按作者报告采信，本计划的验证里会用真实构建复现其中与本 Task 有关的几条。

## 2. 设计审查后补核的事实（2026-12-12，主工作区 master）

| 问题 | 结论 | 依据 |
|---|---|---|
| B9：没有预设时 `botPresets` 写 0 还是不写 | 现有计数（`agentTools`、`views`、`skills`、`profiles`）在 schema 里是必填整数、`summarizeContributions` 总写（含 0），界面与 CLI 只在 `> 0` 时显示。新字段在 schema 里只能是 `Type.Optional`（旧包说明没有它），读的一边必须处理缺省，所以定为“0 不写、有才写”：没有预设的插件的 `nbook-plugin.json` 与各处夹具逐字节不变 | nb-plugin-format/src/package-format.ts:42-52（总写）、:89-96（必填 Count）；cli/plugin.ts:216-225 与 plugins/web/plugin-status.ts:245-252（`> 0` 才显示） |
| F3：服务端“命令交回处”在哪、效果 schema 能不能用在那里 | 内核（nb-harness）在 `#invoke` 里写 `slash-command-threw`（:254）与 `handler-invalid-output`（:260，交回的码是 `slash-command-invalid-output`），但内核不认识界面效果，不能放在那里。agent 插件的服务端出口是 `agentRemote.runSlashCommand`：它拿到内核的成功结果后原样交给浏览器。校验放在这里：效果 schema 只依赖 typebox，放 `agent/shared/slash-effect.ts`；`isText` 所在的 `@notnotype/nb-ui/text` 不引 Vue，后端与 SDK 闭包已有先例（surface.test.ts 的白名单），所以不引入前端依赖。校验失败交回已有的码 `slash-command-invalid-output`（`NoDetail`，不改合同、不升版本），并经同文件的 `report` 写服务端诊断 | nb-harness/src/kernel/session/slash.ts:254-261、:377-401；agent/backend/remote.ts:218-221、:205-206（`report`）；agent/shared/remote.ts:192-202（错误表）、:442-449（版本说明）；agent/backend/plugin.ts:240（`agentRemote` 的装配）；nb-ui/src/text/index.ts:1-8（不引 Vue）、:58-60（`isText`） |
| F3：进程内测试能不能被拦住 | 经 `agentRemote` 的路径能：浏览器、`agentWorld().window().client`（即 `useSessions`）、session-host.test.ts 的 `client` 都走它。直接调内核 `SessionApi.runSlashCommand` 的不经过（slash-commands.test.ts:20 那类）。所以“进程内也拦住”只对经 remote 客户端的测试成立；直连内核的第三方测试靠 SDK 导出的 `isSlashEffect` 自断言 | agent/testing/world.ts:34、:104；agent/backend/plugin.ts:240；agent/slash-commands.test.ts:20 |
| B1：`collectCopyRange` 的判据能否直接复用 | 能，且不必另写判据：对构建的中间目录调 `collectCopyRange(realpath(out), null, {})`，得到的就是 `nbooke pack` 与安装（没有 `files` 时）会带的普通文件清单（只收普通文件，路径任一段是 `node_modules` 或 `.git` 的被剪掉）；声明的 persona、avatar 必须在清单里，memorySeed 目录下至少有一个文件在清单里。plugin-sdk 引它有先例（plugin-sdk/plugin-package.ts:27、:95）。要求：`source` 是真实路径；构建产物的 `package.json` 没有 `files` 字段时才等价于 `null`，实施时先核对 `buildPlugin` 写出的清单里有没有 `files`，有就传进去 | pkg/src/plugin-platform/backend/copy.ts:131-176（含 :22 的 `ALWAYS_EXCLUDED`、:91-102 的 `walk` 只收普通文件）；plugin-sdk/plugin-package.ts:95 |
| B2：贡献 id 重复构建期查不到 | 属实：读取与构建只查入口、贡献点、服务 id 重复；`ContributionBuild.build` 收到的 `contributions` 含顶层与各入口的全部同贡献点声明，在这里按 id 查重 | build-plugin.ts:119（输入）、:752-763（循环与保留名）；nb-runtime/src/plugins/contracts.ts:372（运行时的 `duplicate-contribution`） |
| B2：与 Skill 目录重叠怎么判 | 各步骤共用一个 `extraDir`（build-plugin.ts:752-758），后一步看不到前一步“原样复制”还是“打包改写”。判据改为按目标：目标已存在时，两边是普通文件且字节相同才算同一份，否则冲突报错；目录逐文件判 | build-plugin.ts:752-763；plugin-sdk/skills-build.ts（Skill 会把 JS/TS 打成单文件） |
| B5：`check` 的返回形状与连带改动 | `check` 现在返回 `{ok:false, reason}`，reason 不带字段名；加 `field`（`persona`、`avatar`、`memorySeed`），reason 文本不变，所以 `bots.preset-invalid` 的服务端诊断文本与 presets.test.ts 里对 reason 的断言不变，只新增对 `field` 的断言 | bots/backend/presets.ts:92-110（check）、:72（reason 进诊断） |

## 3. 发布调查（只调查；发版交开发者）

- 版本与发布物：应用、桌面版与插件 SDK 同一个产品版本，写在 packages/neuro-book/package.json 与 `PRODUCT_VERSION`（src/shared/product.ts），`product.test` 核对两处一致。SDK 包由 `bun run build:sdk`（plugin-sdk/pack.ts）生成，npm 上的名字 `@notnotype/nb-plugin-sdk`。
- 现状：npm `latest` 与全部版本到 0.19.2；标签 v0.19.2 是 2026-12-02，此后 master 有 1886 个提交，应用记录的 `[Unreleased]` 已有一批条目。`nbooke create` 写 `^<PRODUCT_VERSION>`（现在 `^0.19.2`），所以作者装到的是旧包，F07 报的现象成立。
- 发版流程（docs/standards/releasing.md）：在主工作区 master 上 `bun run release rehearse` 演练，通过后 `bun run release <版本>`：提交 `release: v<版本>`、打标签、`git push --atomic`、盯流水线；流水线的 `publish-npm`（Environment `release`，trusted publishing）发 SDK 与应用。打标签本身就是发布授权，只由开发者做（repository-workflow.md 的“发布授权”）。`PLUGIN_API_SINCE`（product.ts:18，现为 0.12.1）只在公开面有不兼容改动时改，本 Task 全是新增，不动。
- 本 Task 提给开发者的一步：S0 到 S6 合入 master 后，请开发者决定何时发版与版本号；发出去之前，作者文档里“最低版本”一句要换成实际版本（决定 5，与设计审查 F7 的调和见 plan.md 的 3.6）。我不修改版本、不推标签、不发布。
- F07 的建议“主干用预发布号避免同号不同内容”：不推荐。releasing.md 规定版本是纯数字三段，`release:prepare` 要求版本更高并核对两处一致，`nbooke create` 与 `engines.neurobook` 都用 `^<版本>`，预发布号会让作者的 `^` 范围解析不到。该建议对发布门禁的影响未逐项验证，只据文档判断。替代：靠 `hostFeatures` 与 README 的最低版本一句，让旧版本装上时得到“缺什么”的提示（`bots.presets` 在 v0.19.2 已存在，所以这条对“从预设新建”帮不上，只能靠文档）。
