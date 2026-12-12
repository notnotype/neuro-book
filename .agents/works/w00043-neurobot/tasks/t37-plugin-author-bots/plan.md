# w00043 t37 实施计划草稿：插件作者能做 bot

状态：草稿，只读调查产出，未改仓库。写入 `.agents/works/w00043-neurobot/tasks/t37-plugin-author-bots/plan.md` 前开发者先确认“待确认”一节。
路径都相对 `packages/neuro-book/`（简称 pkg），Spec 相对仓库根。

## 1. Context

起因：2026-12-12 的作者体验试作（research/2026-12-12-bot-experience/author.txt，21 条发现）：第三方只靠公开文档做不出带预设、岗位 Profile、专用工具与斜杠命令的 bot；作者靠读内部 Spec 与源码才做成，其中三处是静默失败（预设文件不进产物、预设无效只写服务端日志、斜杠命令返回值不合界面效果只显示“出错了”）。
期望：作者只靠 SDK 包里的文档与示例，在 `nbooke build` / `nbooke dev` 下得到一个能被 NeuroBook 收下的 bot 预设，出错时在构建期或界面上看到原因。
依据：docs/specs/bots/bots.md（输出 1、5、20 至 22）、bots/memory.md（输出 3、5）、agent/contributions.md（输出 26）、agent/conversation.md（输出 69）、runtime/plugin-api.md（SDK 与作者工具）；ADR 0027（内置与第三方插件平等）。
已确认（开发者 2026-12-12）：按主题建本 Task，范围是 Task README 与派发说明的六项；发版交开发者。
约束：只在主工作区 master 的 Spec/Task 记录上更新文档，代码在 worktree；SDK 新增子路径是 `engines.neurobook` 兼容范围内的承诺（src/sdk/entries.ts 文件头）。

### 对作者报告逐条核实（文件:行，基于主工作区 master 与标签 v0.19.2）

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
| F17 同预设建两个 bot 同名分不出 | 属实，不属本 Task | 产品取舍，记到待确认的“不做” |

未复核：作者在真实应用里观察到的界面现象（预设单选只在多于一个可用预设时画、/proof 只在小禾的菜单里、`hostFeatures` 自动写入 `bots.presets`）按作者报告采信，本计划的验证里会用真实构建复现其中与本 Task 有关的几条。

## 2. 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 构建期带文件与核对 | 现成的 `ContributionBuild`（src/plugin-platform/build/build-plugin.ts:114，plugin-sdk/build.ts:14 的 `CONTRIBUTION_BUILDS`）新增一步 `botsBuild`；文件核对复用运行时那一份（把 backend/presets.ts 的 `check` 导出，定位用 src/plugin-platform/backend/plugin-files.ts 的 `entryInside`，与 `createPluginPackages` 同一套“逐段 lstat、不跟随链接”） | 清单里加通用 `assets`/`files` 复制项：要改清单格式与 Spec，且与预设声明里已写的路径重复；README 教作者在 `package.json` 的 build 脚本里 `cp`：`nbooke dev` 不跑脚本（dev.ts:162），还要作者自己同步规则 |
| 预设声明助手放哪 | 新子路径 `@notnotype/nb-plugin-sdk/bots`，只导出 `botPreset`、`BOT_PRESETS_POINT`、类型 `BotPresetDeclaration` | 见“关键设计”的三候选数字 |
| 斜杠命令效果类型 | 一份 TypeBox 模式放 shared，界面校验与 SDK 类型共用；SDK 给 `SlashEffect` 类型加三个构造函数 | 把内核 `SlashReturn` 改成泛型：内核不认识界面效果（nb-harness 是界面无关的），SDK 转出的 `defineExtension` 又没有地方让作者传类型参数，要另包一层重载，收益只是编译期多拦一类笔误 |
| 其它（解析、校验、复制、测试框架） | 无新依赖：校验用已有的 typebox，复制用 node:fs，测试用 bun test | — |

## 3. 关键设计

### 3.1 src/plugins/bots/shared/preset.ts（新，叶子模块）
- 从 shared/contracts.ts:77-110 挪出 `PresetDeclarationSchema`、`BotPresetDeclaration`、`presetPathProblem`、文件上限常量与 `PRESETS_POINT`，contracts.ts 原样再导出，现有调用方不动。理由：`/bots` 子路径的闭包要小，contracts.ts 带着 `botsContract`（版本 6，已迭代六次）与 nb-runtime 远程，不能随 SDK 公开（src/sdk/surface.test.ts 钉闭包）。
- `presetsPoint.validate` 留在 contracts.ts（要 `normalizeBotName`）；构建步骤需要同一份名字规则时从 contracts.ts 取（构建在应用源码里跑，不受闭包限制）。

### 3.2 pkg/src/sdk/bots.ts（新）与子路径
- 签名：`botPreset(id: string, declaration: BotPresetDeclaration): ContributionDeclaration<BotPresetDeclaration>`（顶层贡献，同 `agentSkills`，src/plugins/agent/shared/points.ts:229）；导出 `BOT_PRESETS_POINT`、类型 `BotPresetDeclaration`。
- 要改：src/sdk/entries.ts（`{subpath: "./bots", file: "bots.ts", server: true, browser: false}`）、tsconfig.json 与 tsconfig.web.json 的 paths、src/sdk/sdk.test.ts、src/sdk/surface.test.ts 的 `CLOSURES`、plugin-sdk/pack.test.ts 的名单；plugin-api.md 的 SDK 子路径一句。先例：commit c359db1c5（`/files`）。
- 子路径的三个候选（数字：新公开子路径 / 新公开值 / 作者多装的包 / 要不要另写已知缺陷的说明）：
  - A 新增 `/bots`（推荐）：1 / 2 个值加 1 个类型 / 0 / 否。从导入路径看得出用了 `nbook.bots`，与 entries.ts 文件头的分法一致，将来开放合同时有地方放。
  - B 放进 `/agent`：0 / 同 / 0 / 否；`/agent` 已是 166 KB 的声明，把另一个内置插件的东西混进去，违背“按内置插件各占一个子路径”。
  - C 不给助手，文档写裸的 `{capability: "bots.presets", ...}`（作者实际就是这样做成的，plugin.ts 的 `descriptor` 收裸声明）：0 / 0 / 0 / 要：字段写错只在装上后被平台拒（插件页“贡献被拒”），没有编译期提示。
- `agentKey`、`botsContract` 不放进 `/bots`（见待确认 1）。

### 3.3 pkg/plugin-sdk/bots-build.ts（新）、build.ts、build-plugin.ts、backend/presets.ts
- `export const botsBuild: ContributionBuild = {capability: "bots.presets", failure: "bot 预设打包失败", build}`，`CONTRIBUTION_BUILDS = [skillsBuild, botsBuild]`。`nbooke build`、`nbooke dev`、示例构建与作者在测试里直接调 `buildPlugin` 走同一路径。
- 对每条声明：按 `PresetDeclarationSchema` 与 `presetsPoint.validate` 校验；用导出的 `check`（核对扩展名、大小、数量、普通文件）在作者目录里核对 persona、avatar、memorySeed；通过后把这三个路径原样复制到 `out` 的同一相对位置（目录递归复制，保留相对路径）。问题写成 `{path: "contributes.<id>", message}`，message 带字段名与路径（例如“avatar：preset/avatar.png 不是插件包里的普通文件”），沿用 skills-build.ts 的 `ManifestProblem` 形状。
- 两条预设共用同一个文件、与 Skill 目录重叠：复制幂等（相同来源同一目标跳过，不同来源同一目标报错）；顶层名字与构建自写文件（package.json、style.css、locales、`<入口>.js`）重名时已有的检查（build-plugin.ts:761-763）报错，不用另写。
- 给 `ContributionBuild.build` 的输入加 `plugin`（插件 id），用来核对“预设 id 以插件 id 加点开头”，与平台的 `idPrefix: "plugin"` 同一条规则。
- 不做：核对 `profile` 指向的 Profile 存在。内置 Profile 的 key 构建期查不到；自己插件的 Profile 在 `agent.profiles` 里，由 Spec 与示例说明，不在构建里猜。
- 不变量：构建期核对与运行时核对必须是同一份函数，规则只改一处；`bots.md` 输出 1 的文件规则不变，只新增“构建同样核对并带上文件”的一条输出。

### 3.4 斜杠命令效果（pkg/src/plugins/agent/）
- `shared/slash-effect.ts`（新）：`SlashEffectSchema`（从 web/session-host.ts:111-115 挪来）、类型 `SlashEffect`、构造函数 `slashNotice(text)`、`slashSubmit(text)`、`slashOpenSession(sessionId)`，各返回 `{value: SlashEffect}`。`SlashEffect` 的 `text` 要与内核的 `JsonValue` 对得上（`ns?:`、`params?:` 这类可选字段是否合 `exactOptionalPropertyTypes`）：第一步写类型对照测试（赋给 `{value?: JsonValue}` 编得过），编不过就把 notice 的文字类型收成 JSON 友好的写法。
- SDK：src/sdk/agent.ts 加转出；JSDoc 写清“不是这三种形状，输入框只显示‘出错了’”；surface.test.ts 的 `./agent` 闭包多一个文件。
- 界面：web/session-host.ts:1941-1944 效果读不懂时不再用 `conversation.slash.failed`，改新键 `conversation.slash.invalidEffect`（“/{{name}} 交回的结果界面读不懂”，zh-CN 与 en-US 两份目录，locales/zh-CN.json:353 起的 `slash` 组），并经 `deps.report("slash-effect-unreadable", …, {plugin, command, value: 摘要})` 记浏览器诊断，摘要截 200 个字符、不含超长内容。Spec conversation.md 输出 69 已写“失败时说明带命令名与原因”，补一句“效果读不懂时原因是结果读不懂，诊断带命令名与结果摘要”。
- 不变量：已有测试 src/plugins/agent/session-host.test.ts:4443、4466 断言旧键，随这一片改。内核（nb-harness）与 `SlashReturn` 不动。

### 3.5 安装摘要里的 bot 预设（pkg 与 packages/nb-plugin-format）
- `ContributionSummary` 加可选字段 `botPresets?: number`（package-format.ts:30-53 与 :89-96 的 schema 用 `Type.Optional`，旧包说明、旧市场索引照读，新字段旧客户端也不拒：schema 未写 `additionalProperties: false`）；`summarizeContributions` 数 `bots.presets`；src/cli/plugin.ts:216 的 `contributesText` 加“N 个 bot 预设”；插件页 plugin-status.ts:245-252 与 locales（zh-CN、en-US 各一键 `contrib.botPresets`）；Spec plugin-sources.md:57 与 :88 一句。nb-plugin-format 是 `private` 的 0.1.0，不涉及发版。
- 这一片只让“带有什么”可见；运行时哪条预设不可用的原因见待确认 2。

### 3.6 作者文档与示例（pkg/plugin-sdk/）
- README 新增一节“做一个 bot”，放在“给插件的 Profile 加上 Agent 模式”之后，自含这些规则，不让作者读 Spec 才能动手：预设声明（`botPreset`、字段与上限、路径相对插件包、构建会带上文件、缺文件构建失败）；岗位 Profile（不写 `prompt` 时缺省布局把 persona、memory 两个槽收进系统块，要自己摆槽时的最小写法，工具清单与 `nbook.agent.modes` 的引用）；记忆种子（`alwaysLoad: true` 的 frontmatter 常驻，其余按需读）；`bot://`（单数地址，只在 bot 主对话里，`memory/` 下已有目录里写不问，`persona.md` 按审批模式，头像等只读）；只给自己 bot 的工具与命令（`agentExtension(id, {install: "on-request"})`、Profile 声明 `referencedExtensions`、命令 `sessions: "owned"` 三件事配合；用 `ToolSessionContext.owner` 判断是不是 bot 主对话）；命令的返回值（三种效果与构造函数）；眼下没有的（周期任务、程序化新建 bot、主动发话）；用到的最低版本（待确认 5）；调测时工具线名把 `.` 写成 `__`。
- 同步改：README.md:396 的“测试业务逻辑”改成“进程内测试第三方还用不了（示例场景在仓库里、依赖应用内部路径）；预设的自检用 `buildPlugin`（`/build` 子路径）在 `bun test` 里构建并断言”，附 8 行写法；示例 README 的插件表与场景表（examples/README.md:105-130、:164-173）；pack.ts 随包的 Spec 副本因 README 新链接多带 bots/bots.md（76 KB）与 bots/memory.md（42 KB），SDK 的 specs/ 约 660 KB 变成约 780 KB；agent/conversation.md（108 KB）不链，效果规则写在 README 与 `SlashEffect` 的 JSDoc 里。
- 示例插件 `examples/plugins/proofreader`（publisher `example`，id `example.proofreader`），由作者的“校对员小禾”整理：`plugin.ts`（`botPreset`）、`shared/contracts.ts`、`backend/plugin.ts`（岗位 Profile 不写 prompt、两个工具、`on-request` 扩展与 `/proof`，返回 `slashNotice`）、`preset/avatar.png`（自己生成的小图，几百字节）、`preset/persona.md`、`preset/memory/`（一个常驻文件、一个按需文件）、`locales/zh-CN.json`。注释按教学材料写（根 AGENTS.md“注释”的例外），只从 SDK 导入。
- 场景 `scenarios/11-bot-preset.test.ts`：先 `buildExample("proofreader", out)`，以 `out` 作插件包根装进真实内核、`nbook.agent`、`nbook.bots` 与 fakeEndpoint（装配照作者稿与 scenarios/10 抄，去掉 console.log）；断言：预设可用、新建 bot、主对话请求里有人设与常驻记忆而没有按需文件、两个工具被调、`note-correction` 写进 bots/<id>/memory/、`/proof` 只在小禾的命令清单里不在星璃的、`/proof` 的返回值过 `SlashEffectSchema`（进程内测试看不到界面，这条补上 F10 的缺口）。
- 不加 `nbooke create --kind bot`：复制示例已够，见待确认 4。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| docs/specs/bots/bots.md | 输出 1 之后新增一条“构建核对并带上预设文件”及编号验收；输入与前置条件里提 `botPreset`；实现合同写 `bots-build.ts` 与 `/bots` 子路径 |
| docs/specs/runtime/plugin-api.md | SDK 子路径列表加 `/bots`；“作者工具”的构建一条加“带预设文件”（与 :149 的 Skill 一条并列） |
| docs/specs/runtime/plugin-sources.md | :57 贡献摘要加 `botPresets`；:88 确认信息一句 |
| docs/specs/agent/conversation.md | 输出 69：效果读不懂的说明与诊断 |
| docs/specs/agent/contributions.md | 输出 26 旁加一句“给某个 bot 专属扩展”的指引链接到 bots.md |
| packages/neuro-book/CHANGELOG.md | `[Unreleased]` 新增条目（SDK 的 `/bots`、`nbooke build/dev` 带预设文件与构建期核对、安装摘要列预设、斜杠命令效果读不懂的提示），数据格式不变 |
| plugin-sdk/README.md、examples/README.md | 如 3.6 |

## 5. 切片

每片一个提交，只暂存本片文件；先在 worktree 里写代码，Spec 与 Task 记录在主工作区 master 上改。开工前在起点先跑一遍验证里列的文件记基线（plugin-authoring.e2e.ts 单独跑，先看负载）。

| 片 | 内容（对应关键设计） | 自跑验证 |
|---|---|---|
| S0 | 先把 Spec 写到位：bots.md 新输出与验收、plugin-api.md、plugin-sources.md、conversation.md 输出 69（第 4 节）；定编号。在主工作区 master 提交 | `bun run docs:check`、`bun run governance:check`（Spec 注册表与链接） |
| S1 | 3.1 叶子模块、3.2 `/bots` 子路径与 `botPreset` | `bun test src/sdk plugin-sdk/pack.test.ts src/plugins/bots src/architecture.test.ts`；`bun run typecheck` |
| S2 | 3.3 `botsBuild` 与 `check` 导出、`plugin` 入参 | `bun test plugin-sdk/build-plugin.test.ts plugin-sdk/dev.test.ts src/plugins/bots/backend/presets.test.ts` |
| S3 | 3.4 效果模式、SDK 转出、界面文案与诊断 | `bun test src/plugins/agent/session-host.test.ts src/sdk`；vitest 跑 agent 文案目录测试；在开发服务上点一遍（见验证） |
| S4 | 3.5 摘要字段与展示 | `bun test src/cli packages/nb-plugin-format plugin-sdk/plugin-package.test.ts`；vitest 跑 src/plugins/plugins（dom 与 locales 测试） |
| S5 | 3.6 示例插件与场景 11（依赖 S1 到 S3） | `bun run build:examples proofreader`；`bun test plugin-sdk/examples/scenarios/11-bot-preset.test.ts src/architecture.test.ts` |
| S6 | 3.6 README、示例 README、pack 的 Spec 副本、CHANGELOG | `bun test plugin-sdk/pack.test.ts plugin-sdk/template.test.ts`；`bun run build:sdk` 后看 specs/ 与链接 |
| S7 | 第三方冒烟（只验证，不提交）与发布调查整理，交开发者 | 见验证第 3 条 |

审查：S1、S2 动 SDK 公开面与构建，S3 与 S4 碰界面与格式，范围中等。建议 S0 写完先让一个 `reviewer`（Sonnet）审 Spec 与计划（主要看公开面承诺与 `ContributionSummary` 改格式）；S1 到 S6 做完一次普通审查（前端部分很小，S3 的界面文案与 S4 的插件页并入同一审查，不单拆）。不开 omp：不碰内核时序、日志格式与跨进程。

## 6. 验收映射

S0 写定后补编号；下面用“新-N”占位，编号定了照填。

| Spec 条目 | 覆盖 |
|---|---|
| bots.md 新-1（构建核对并带上预设文件：缺文件、越界、链接、超限、扩展名都构建失败且写明字段） | plugin-sdk/build-plugin.test.ts 新 describe“bot 预设（bots.presets）”；运行时的同一规则保持 bots.md 输出 1 与 presets.test.ts |
| bots.md 新-2（`nbooke dev` 的构建同样带预设文件） | plugin-sdk/dev.test.ts 一条；build-plugin.test.ts 里 `buildPlugin` 的 `dev` 选项一条 |
| bots.md 输出 20 至 22 与新-1 合起来（构建出的包能被装上、新建 bot、人设与记忆进主对话） | 场景 11，以构建产物作插件包根 |
| plugin-api.md SDK 子路径 `/bots` | src/sdk/sdk.test.ts、surface.test.ts、plugin-sdk/pack.test.ts |
| plugin-sources.md 贡献摘要 `botPresets`、确认信息 | nb-plugin-format 的 package-format.test.ts、src/cli/cli.test.ts、plugin-sdk/plugin-package.test.ts、plugins 页 dom 与 locales 测试 |
| conversation.md 输出 69（效果读不懂：带命令名、诊断带摘要） | src/plugins/agent/session-host.test.ts（改 :4443 附近的“读不懂”用例：断言新键与诊断被记） |
| 斜杠命令三种效果各自生效 | session-host.test.ts 已有 notice，补 submit、open-session 的构造函数用例（若原来没有） |

变异检查（提交后再改，恢复用 `git show HEAD:<文件> > <文件>`）：删掉 botsBuild 的复制 → build 与场景 11 都要红；删掉构建期核对 → 缺文件用例要红；效果校验放宽成全收 → session-host 用例要红；`ContributionSummary` 不数预设 → cli 与 dom 用例要红。否定断言（“缺文件不进包”“按需文件不进请求”）都要有变异证明不是空过。

## 7. 验证

1. 合入前跑一次的清单：`bun run test:affected` 之外，指名 plugin-sdk/build-plugin.test.ts、dev.test.ts、pack.test.ts、plugin-package.test.ts、template.test.ts、examples/scenarios/11-bot-preset.test.ts、src/sdk/、src/architecture.test.ts、src/plugins/bots/、src/plugins/agent/session-host.test.ts、src/cli/cli.test.ts、packages/nb-plugin-format、vitest 的 src/plugins/plugins；`bun run typecheck` 三段（vue-tsc 内存不够时加 `NODE_OPTIONS=--max-old-space-size=6144`）。长验证前看负载。
2. e2e：合入前 1 个文件 `e2e/plugin-authoring.e2e.ts`（作者从 create 到 build 到 dev 的真实流程，覆盖 CONTRIBUTION_BUILDS 改动是否破坏既有流程），起点先跑基线；要消除的不确定性只有“新步骤没误伤没有预设的插件”。不新增 e2e。plugins.e2e.ts 只在摘要文字对没有预设的插件有变化时才跑，预期不变。
3. 第三方冒烟（S7，真实流程，不进仓库）：`bun run build:sdk` 出 tarball；在 /tmp 一个全新目录用 `prox bun add -d <tarball>` 装进去，`nbooke create` 一个空插件，把示例 proofreader 复制过来，依次：`nbooke build` 看 dist 里有 preset/ 且清单 hostFeatures 含 `bots.presets`；删掉头像再 build 应失败并写明字段；`nbooke pack` 看 zip 里有 preset/；用 `nbook plugin install` 装进开发状态根（`--state-root` 指临时目录，不碰日常数据）。这一步直接复现作者报告的 F06、F12。
4. 界面：S3 的新文案在开发服务上点一遍（`nbdev dev start` 用 run_in_background 起，不直接 `bun run dev`）：装上构建出的示例，新建 bot，发 `/proof`；再临时让命令返回 `{value: {problems: 2}}`，看到新文案与浏览器诊断。交付前核对第 6 节的变异检查都做过。
5. 留下未验证：不调真实模型（场景用 fakeEndpoint）；macOS 与桌面版；npm 上真实发布后的 `nbooke create` 拿到的 SDK（要等发版）。

## 8. 测试分工

不分。范围是 6 个中小切片、无大型 e2e，主会话自己写；场景 11 与构建测试跟设计绑在一起，不交子代理。

## 9. 不做与风险

不做：周期任务、程序化新建 bot、主动发话（F13，产品里没有，只在文档写明“眼下没有”）；`nbooke create --kind bot`（F16）；预设声明里“重名时加后缀或限一个”（F17，产品取舍）；主干 SDK 用预发布号（F07，见第 10 节）；进程内测试世界（F08，见待确认 3）；插件页显示运行时预设不可用的原因（待确认 2）。
风险：
- `/bots` 是兼容承诺：只放 `botPreset`、常量与类型三样，闭包由 surface.test.ts 钉住；declaration 字段以后加字段要走 `hostFeatures` 的 `bots.presets/<字段>`（GUIDELINES.md:36）。
- 构建期核对与运行时核对要同一份函数：让 presets.test.ts 与新的构建测试用同一组坏输入，防止两边分叉。
- `ContributionBuild` 的输入加 `plugin` 会碰 skillsBuild 的签名：它不读这个字段，类型兼容；改完跑 skills 相关测试（build-plugin.test.ts 的 Skill 一节、plugin-skills.test.ts）。
- 示例的头像是二进制，进 Git 要小（几百字节）；pack.ts 的 `isShippedExampleFile` 只排除 dist、node_modules 与 *.test.ts，会随包带上，符合预期。
- 与别的 Task 的交叉：t38（通用预设）改预设与新建 bot 对话框，t36 改人设记忆失效提示，都读写 bots.md；S0 前先看它们是否已改 bots.md，避免编号冲突。
- 插件作者文档同时是应用内 Agent 读的 `docs://builtin/sdk/`（pack.ts:360-364 的 `writeSdkDocs`），README 新节会让应用里的 Agent 也看到，措辞要对第三方作者成立。

## 10. 发布调查（只调查；发版交开发者）

- 版本与发布物：应用、桌面版与插件 SDK 同一个产品版本，写在 packages/neuro-book/package.json 与 `PRODUCT_VERSION`（src/shared/product.ts），`product.test` 核对两处一致。SDK 包由 `bun run build:sdk`（plugin-sdk/pack.ts）生成，npm 上的名字 `@notnotype/nb-plugin-sdk`。
- 现状：npm `latest` 与全部版本到 0.19.2；标签 v0.19.2 是 2026-12-02，此后 master 有 1886 个提交，应用记录的 `[Unreleased]` 已有一批条目。`nbooke create` 写 `^<PRODUCT_VERSION>`（现在 `^0.19.2`），所以作者装到的是旧包，F07 报的现象成立。
- 发版流程（docs/standards/releasing.md）：在主工作区 master 上 `bun run release rehearse` 演练，通过后 `bun run release <版本>`：提交 `release: v<版本>`、打标签、`git push --atomic`、盯流水线；流水线的 `publish-npm`（Environment `release`，trusted publishing）发 SDK 与应用。打标签本身就是发布授权，只由开发者做（repository-workflow.md 的“发布授权”）。`PLUGIN_API_SINCE`（product.ts:18，现为 0.12.1）只在公开面有不兼容改动时改，本 Task 全是新增，不动。
- 本 Task 提给开发者的一步：S0 到 S6 合入 master 后，请开发者决定何时发版与版本号；发出去之前，作者文档里“最低版本”一句要换成实际版本（待确认 5）。我不修改版本、不推标签、不发布。
- F07 的建议“主干用预发布号避免同号不同内容”：不推荐。releasing.md 规定版本是纯数字三段，`release:prepare` 要求版本更高并核对两处一致，`nbooke create` 与 `engines.neurobook` 都用 `^<版本>`，预发布号会让作者的 `^` 范围解析不到。该建议对发布门禁的影响未逐项验证，只据文档判断。替代：靠 `hostFeatures` 与 README 的最低版本一句，让旧版本装上时得到“缺什么”的提示（`bots.presets` 在 v0.19.2 已存在，所以这条对“从预设新建”帮不上，只能靠文档）。

## 11. 待确认

1. 要不要导出 `agentKey` 与 `botsContract`（F13）。推荐：本 Task 不导出。理由：（a）`botsContract` 已迭代到版本 6（contracts.ts 注释逐版记着不兼容），日程、主动发话还没落地，现在公开等于把会变的形状写成兼容承诺；（b）`agentKey` 是 `nbook.agent` 的全套会话服务（建会话、跑任务、持有），公开面大，而作者要的“主动给 bot 发话、定时唤醒”产品里没有投递口；（c）ADR 0027 要求内置与第三方平等，所以不是原则上不开，而是等 schedule 落地、接口稳定后另开 Task，届时放 `/bots`（所以 3.2 现在就选了 `/bots` 这个位置）。需要的话本 Task 只在 README“眼下没有的”里写明。
2. 预设运行时不可用的原因要不要进插件页（F12 后半）。推荐：拆成后续 Task，本 Task 只做构建期核对与摘要。理由：构建期核对后，经 `nbooke build` 出的包不会再缺文件，剩下的是手装未构建的目录或规则变化；而插件页的问题只来自内核目录里的 `contribution.validation`（problems.ts:14-18），`validate` 按合同是纯函数（contracts.ts:71-75）放不下文件核对，要新加一种 `PluginProblem`（`contribution-unusable`）加一个让 `nbook.bots` 上报的宿主能力：约 10 个文件（plugin-platform/shared/types.ts:66-110 的线上格式、problems.ts、start.ts、PluginsPage.vue:221-250 与 locales、Lab 夹具、plugin-install.md 输出 10）与一份线上格式的兼容处理。若开发者要在本 Task 里做，作为 S4 之后的 S4b，另加一轮前端审查。
3. 第三方测试工具开放多少、放哪（F08）。三个候选的数字（新公开子路径 / 新公开导出 / 作者多装的包 / 要不要另写已知缺陷说明）：
   - A 只改文档（本 Task 做）：0 / 0 / 0 / 要：README 写明进程内场景测试第三方暂时用不了，预设自检用 `buildPlugin`。
   - B `/testing` 只发 `fakeEndpoint`（156 行零导入）：1 / 1 到 2 / 0 / 要：它只能配合一个真的 `nbook` 进程做黑盒测试（作者要自己往开发状态根写服务商设置，设置键是应用内部格式，不一并发 `localModelSettings`），价值有限。
   - C `pluginWorld`（进程内：真实内核、nbook.agent、nbook.bots、假端点）：1 / 约 5 到 8（估计：world、端点、客户端类型、状态根与诊断）/ 视打包方式 / 要：`agentWorld`（world.ts）有约 15 条应用内部导入并连带 settingsWorld 与各内置插件后端，而应用包只有 `server/` 的单文件打包（pack-app.ts:293 的 `files`），没有可导入的源码，要新做一个与应用版本绑死的测试支持包，等于一个新 Task。
   推荐 A，并把 C 作为后续 Task 候选，先问有没有第三方真有进程内测试的需求，再决定。
4. 要不要给 `nbooke create` 加 `--kind bot`（F16）。推荐：不加，先让示例可复制。理由：新增一种模板要维护第二份模板与它的测试（template.test.ts），而示例已被 `build:examples` 与场景 11 持续验证；等看到作者复制示例仍卡在样板上再做。
5. 作者文档里“最低版本”怎么写。推荐：README 与 CHANGELOG 写“需要含本改动的版本（见变更记录）”，不在代码里写死数字；发版提交里由发版的人把它换成实际版本号（列入第 10 节“交开发者”的一步）。理由：版本号要到发版才定，现在写会错；先写数字再改比先留占位更危险（可能被带进发布）。
6. 预设无效时的 `profile` 核对（3.3 的“不做”）。推荐：不做。若开发者希望，自己插件前缀的 `profile` 可以在构建里核对是否在清单的 `agent.profiles` 里，但 `ContributionBuild` 只看到本贡献点的声明，要把整份清单也交进去，是接口扩大。

## 12. 建议拆分

整体约 7 片，每片小；没有必要拆 Task。若开发者在待确认 2 选“本 Task 做”，把 S4b（插件页原因）单拆成 t37 的后续 Task，不放在同一提交序列里：它碰平台的线上格式。想先出一版小的：S0、S1、S2、S5、S6 是“作者能做出 bot”的最小闭环（文档、示例、构建带文件），S3、S4 是体验增强，可后做。

## 13. 写入 plan.md 时的说明

本草稿约 3.3 万字符，超出计划写法里“正文约一万字以内”的建议。写进 Task 目录时：第 1 节的核实表移到 `plan/verification.md`（或并入 research 目录的核实记录），第 3 节按 3.1 到 3.6 拆成 `plan/<切片>.md`，派子代理时只给正文与它那一片。正文保留第 1 节摘要、第 2、5、6、7、9、11 节。
