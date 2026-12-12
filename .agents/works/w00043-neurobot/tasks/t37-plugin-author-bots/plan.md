# w00043 t37 实施计划（草稿 2，按设计审查改）：插件作者能做 bot

状态：草稿 2，待开发者确认后实施。草稿 1 的设计审查（前端 9 条、后端 9 条）按 [处理结果](evidences/design-review-disposition.txt) 落进本稿，除 F6 外 17 条各落在哪节见末尾对照表。逐条核实表、审查后补核的事实（带文件:行）与发布调查在 [plan/verification.md](plan/verification.md)。
路径相对 `packages/neuro-book/`（简称 pkg），Spec 相对仓库根。3.3、3.4、3.6 的实施细节拆在 [plan/bots-build.md](plan/bots-build.md)、[plan/slash-effect.md](plan/slash-effect.md)、[plan/docs-examples.md](plan/docs-examples.md)，派子代理时给正文加它那一片。

## 1. Context

起因：2026-12-12 的作者体验试作（[author.txt](../../research/2026-12-12-bot-experience/author.txt)，21 条发现）：第三方只靠公开文档做不出带预设、岗位 Profile、专用工具与斜杠命令的 bot；作者靠读内部 Spec 与源码才做成，其中三处是静默失败：预设文件不进产物、预设无效只写服务端日志、斜杠命令返回值不合界面效果只显示“出错了”。
期望：作者只靠 SDK 包里的文档与示例，在 `nbooke build` / `nbooke dev` 下得到一个能被 NeuroBook 收下的 bot 预设；出错时在构建期、界面或诊断里看到原因。
核实结论：21 条里 F02、F03、F07、F15 部分或全部不属实（链接被改写成文字而非断链、第三方确实没有测试替身、`bots.presets` 在 0.19.2 已存在、假端点用完回“好”不重复），其余属实；详见 verification.md。
依据：docs/specs/bots/bots.md（输出 1、5、20 至 22）、bots/memory.md（输出 3、5）、agent/contributions.md（输出 26）、agent/conversation.md（输出 69）、runtime/plugin-api.md；ADR 0027（内置与第三方插件平等）。
已确认（开发者 2026-12-12，六项按推荐，见第 10 节）；t38 的通用预设沿用现有声明字段，不改字段形状，`/bots` 的字段可按现状冻结。发版交开发者。
约束：Spec 与 Task 记录只在主工作区 master 上改，代码在 worktree；SDK 新增子路径是 `engines.neurobook` 兼容范围内的承诺（src/sdk/entries.ts 文件头）。

## 2. 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 构建期带文件与核对 | 现成的 `ContributionBuild`（build-plugin.ts:119，build.ts 的 `CONTRIBUTION_BUILDS`）新增 `botsBuild`；文件核对复用运行时那一份 `check`；“安装与打包会不会带上”复用 `collectCopyRange`（copy.ts:131），不另写判据；种子文件名复用 `uploadPathProblem`（nb-plugin-format 的 `./package`） | 清单加通用 `assets` 复制项：要改清单格式与 Spec，且与声明里的路径重复；教作者在 build 脚本里 `cp`：`nbooke dev` 不跑脚本 |
| 预设声明助手 | 新子路径 `@notnotype/nb-plugin-sdk/bots`，只导出 `botPreset`、`BOT_PRESETS_POINT`、类型 `BotPresetDeclaration`；定义在 `bots/shared/preset.ts`，`src/sdk/bots.ts` 只再导出（与 sdk/files.ts 的约定一致，`exports.md` 才列得出） | 放进 `/agent`（已 166 KB，混入另一个内置插件）；不给助手只写裸声明（字段写错装上才被拒） |
| 斜杠命令效果 | 一份 TypeBox 模式放 agent/shared，服务端出口、浏览器兜底、SDK 构造函数与 `isSlashEffect` 共用 | 内核 `SlashReturn` 改泛型：内核界面无关，SDK 转出的 `defineExtension` 没处传类型参数 |
| 其它（解析、校验、复制、测试框架） | 无新依赖：typebox、node:fs、bun test | — |

## 3. 关键设计

### 3.1 bots/shared/preset.ts 与 bots/backend/preset-files.ts（新，两个叶子）
- `shared/preset.ts` 收：`PRESETS_POINT`、`PresetDeclarationSchema`、`BotPresetDeclaration`、`presetPathProblem`、文件上限常量、`normalizeBotName` 与它的常量和类型（`BOT_NAME_MAX`、`BotNameCheck`）、`presetsPoint`（`validate` 要名字规则）、`botPreset(id, declaration): ContributionDeclaration<BotPresetDeclaration>`（顶层贡献，同 `agentSkills`，agent/shared/points.ts:229）。`shared/contracts.ts` 原样再导出，现有调用方不动。理由：`/bots` 与构建的闭包不能带 `botsContract`（版本 6、已迭代六次）与 nb-runtime 远程。
- `backend/preset-files.ts` 收 `check`、`sizedFile`、`seedProblem`，只依赖 node:fs、shared/preset.ts。`check` 失败交 `{ok:false, field, reason}`（`field` 是 `persona`、`avatar`、`memorySeed`），reason 文本不变：`bots.preset-invalid` 的诊断文本与 presets.test.ts 里对 reason 的断言不变，只新增对 `field` 的断言。presets.ts 改成引用它。
- 不变量：构建与运行时用同一份 `check`，规则只改一处。

### 3.2 pkg/src/sdk/bots.ts 与子路径
- 要改：src/sdk/entries.ts（`{subpath: "./bots", file: "bots.ts", server: true, browser: false}`）、tsconfig.json 与 tsconfig.web.json 的 paths、src/sdk/sdk.test.ts、surface.test.ts 的 `CLOSURES`（闭包只应有 shared/preset.ts）、plugin-sdk/pack.test.ts 的名单、plugin-api.md 的子路径一句。先例：commit c359db1c5（`/files`）。
- tsconfig.web.json：`src/sdk/bots.ts` 若进了浏览器 tsc 范围且报错就照 `src/sdk/agent.ts` 加进 `exclude`；示例 `plugin-sdk/examples/plugins/proofreader` 引 `/bots`、`/agent`，必须同 skill-pack、word-stats 一样排除（见 skill-pack/plugin.ts 头注释）。S1 先跑 `bun run typecheck` 定。
- `agentKey`、`botsContract` 不放进 `/bots`（决定 1）。

### 3.3 pkg/plugin-sdk/bots-build.ts（新）、build.ts、build-plugin.ts

新增 `botsBuild`（`ContributionBuild`，输入加 `plugin`），`nbooke build`、`nbooke dev`、示例构建与测试里的 `buildPlugin` 走同一路径。对每条声明按顺序：重复 id 与 id 前缀、schema 与 `validate`、共用的 `check`、种子文件名 `uploadPathProblem`；全过才复制，目标已存在按字节判；复制后用 `collectCopyRange` 核对“pack 与安装会带上”。共用坏输入表 `bots/backend/testing/bad-presets.ts` 让运行时与构建各跑一遍；闭包守卫防 `botsContract` 进 SDK 的 build.js。不核对 `profile`（决定 6）。细节见 [plan/bots-build.md](plan/bots-build.md)。

### 3.4 斜杠命令效果（pkg/src/plugins/agent/）

模式、构造函数与 `isSlashEffect` 放 `shared/slash-effect.ts`；校验在服务端 `agentRemote.runSlashCommand`（remote.ts:218）：读不懂时写服务端诊断 `slash-effect-invalid`，交回已有的码 `slash-command-invalid-output`，不动内核与合同；浏览器把该码映射到新键 `conversation.slash.invalidOutput`（“已执行，但……结果没有显示”），并以同一校验兜底。notice 文字收紧为非空 `Text`。细节、文案与 SDK 转出见 [plan/slash-effect.md](plan/slash-effect.md)。

### 3.5 安装摘要里的 bot 预设（nb-plugin-format 与 pkg）
- `ContributionSummary` 加 `botPresets?: number`（nb-plugin-format 自己定 `BOT_PRESETS_POINT = "bots.presets"` 常量，不引应用）；`ContributionSummarySchema` 用 `Type.Optional(Count)`（旧包说明、旧索引照读）；`summarizeContributions` 有预设才写、0 不写：没有预设的插件的 `nbook-plugin.json` 与夹具不变（现有计数总写，但新字段在 schema 里只能可选，读的一边必须处理缺省）。`ContributionCounts`（plugin-status.ts:231）同加可选字段。
- 次序：`botPresets` 紧接 `profiles` 之后。CLI（cli/plugin.ts:216）与界面（plugin-status.ts:245）各加一项，词都是“bot 预设”，各有断言，不重构两处硬编码拼接。
- 文案键：zh `contrib.botPresets_other`「{{count}} 个 bot 预设」；en `contrib.botPresets_one`、`_other`；locales.test.ts 的 `ENGLISH_ONE` 加 `contrib.botPresets_one`。
- Lab：登记英文市场行场景 `{serverCode:true, agentTools:2, profiles:1, botPresets:1}` 按 390 宽截图，核对新增项是否被单行省略号吃掉；被吃掉时把截图交开发者定（市场行允许两行是已有取舍，不在本 Task 自行改）。
- Spec plugin-sources.md:57 与 :88 各一句。nb-plugin-format 是 private 的 0.1.0，不涉及发版。

### 3.6 作者文档与示例（pkg/plugin-sdk/）

README 新增“做一个 bot”：版本自查办法放第一段，其后依次是眼下没有什么、最小清单、记忆与 `bot://`、命令返回值全写（含 void、reject、文字引用）、调测与诊断位置；示例插件 proofreader 与场景 11（经 `agentWorld().window().client`，效果校验也被拦住）；随包 Spec 副本多带 bots 两份。细节见 [plan/docs-examples.md](plan/docs-examples.md)。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| docs/specs/bots/bots.md | 输出 1 之后新增“构建核对并带上预设文件”（含重复 id、空种子目录、node_modules 与 .git 段、种子文件名规则）及编号验收；输入里提 `botPreset`；实现合同写 bots-build.ts、preset-files.ts 与 `/bots` |
| docs/specs/runtime/plugin-api.md | SDK 子路径加 `/bots`；“作者工具”的构建一条加“带预设文件”（与 :149 的 Skill 并列）；`/agent` 加效果构造函数与 `isSlashEffect` |
| docs/specs/runtime/plugin-sources.md | :57 贡献摘要加 `botPresets`（0 不写）；:88 确认信息一句 |
| docs/specs/agent/conversation.md | 输出 69：服务端校验效果；读不懂时说明“已执行、结果没有显示”（不引导重试），服务端诊断带命令名与摘要 |
| docs/specs/agent/contributions.md | 输出 26 旁加“给某个 bot 专属扩展”的指引，链到 bots.md |
| packages/neuro-book/CHANGELOG.md | `[Unreleased]` 新增：SDK `/bots`、构建与 dev 带预设文件并核对、安装摘要列预设、斜杠命令效果校验与新提示 |
| plugin-sdk/README.md、examples/README.md | 见 3.6 |

## 5. 切片

每片一个提交，只暂存本片文件。代码在 worktree，Spec 与 Task 记录在主工作区 master。开工前先在起点跑一遍第 7 节的 e2e 文件记基线（看负载）。

| 片 | 内容（关键设计） | 自跑验证 |
|---|---|---|
| S0 | Spec 先写到位（第 4 节），定编号；主工作区提交 | `bun run docs:check`、`bun run governance:check` |
| S1 | 3.1 两个叶子、3.2 `/bots` 与 tsconfig | `bun test src/sdk plugin-sdk/pack.test.ts src/plugins/bots src/architecture.test.ts`；`bun run typecheck` |
| S2 | 3.3 `botsBuild`、坏输入表、闭包守卫 | `bun test plugin-sdk/build-plugin.test.ts plugin-sdk/bots-build.test.ts src/plugins/bots/backend/presets.test.ts src/plugins/agent/plugin-skills.test.ts` |
| S3 | 3.4 效果模式与构造函数、服务端校验、界面键、SDK 转出 | `bun test src/plugins/agent/session-host.test.ts src/plugins/agent/sessions.test.ts src/plugins/agent/shared src/sdk`；vitest 跑 agent 文案目录测试；开发服务上点一遍 |
| S4 | 3.5 摘要字段、展示、Lab 英文场景 | `bun test src/cli packages/nb-plugin-format plugin-sdk/plugin-package.test.ts`；vitest 跑 src/plugins/plugins；390 截图 |
| S5 | 3.6 示例与场景 11（依赖 S1 至 S3） | `bun run build:examples proofreader`；`bun test plugin-sdk/examples/scenarios/11-bot-preset.test.ts src/architecture.test.ts` |
| S6 | 3.6 README、示例 README、pack 的 Spec 副本、CHANGELOG | `bun test plugin-sdk/pack.test.ts plugin-sdk/template.test.ts`；`bun run build:sdk` 后看 specs/ 与链接、`exports.md` 的 `/bots` 一节 |
| S7 | 第三方冒烟（只验证不提交），交开发者 | 见第 7 节 |

审查：S0 写完先派一个 `reviewer`（Sonnet）审 Spec 与公开面；S1 至 S6 做完一次普通审查，前端部分（S3 文案、S4 插件页与市场行）并入同一审查。不开 omp。

## 6. 验收映射

S0 定编号后把“新-N”替换成实际编号。

| Spec 条目 | 覆盖 |
|---|---|
| bots.md 新-1（构建核对并带上文件：坏输入表里 `both` 与 `build` 两类都构建失败且写明字段） | plugin-sdk/build-plugin.test.ts 新 describe“bot 预设”按 bad-presets 表驱动；presets.test.ts 按同一张表（`both` 类）跑运行时 |
| bots.md 新-2（重复 id；与 Skill 产物冲突按字节判；空种子目录、node_modules 与 .git 段） | build-plugin.test.ts 对应用例；Skill 与预设共用同一文件各一例（字节相同过、不同报错） |
| bots.md 新-3（`nbooke dev` 的构建同样带文件） | build-plugin.test.ts 里 `buildPlugin` 的 `dev` 选项一条；dev.test.ts 不跑（dev.ts 不改，它起真实 SDK 与监管进程，开销大而无新增覆盖） |
| bots.md 输出 20 至 22 与新-1 合起来 | 场景 11（构建产物作插件包根） |
| plugin-api.md `/bots` 与 `/agent` 新导出 | src/sdk/sdk.test.ts、surface.test.ts、pack.test.ts（含 `exports.md` 的 `/bots` 一节列出 `botPreset`、`BOT_PRESETS_POINT`） |
| plugin-sources.md `botPresets`（0 不写、旧形状可读） | package-format.test.ts：旧形状 info、带多余键的 info、旧市场索引都能读；`summarizeContributions` 无预设不写键；cli.test.ts 断言“1 个 bot 预设”；PluginsPage.dom.test.ts 确认框、详情页、市场行各一例，英文 1 个与 2 个各一、zh 一例，摘要里同时有 profiles 验证次序；locales.test.ts |
| conversation.md 输出 69（效果读不懂：已执行、结果没有显示；服务端诊断） | sessions.test.ts 经 `client` 的服务端用例，传收集型 `report`，先断言被调用再断言码与摘要；session-host.test.ts 的 UI 用例见下 |
| 效果各种读不懂与合法效果 | 服务端：`{kind:"explode"}`、notice `text: 42`、`{msg:"x"}`、空串、`value: null`（合法，无效果）、`written` 为 `later` 且读不懂（失败说明优先）、5000 字符的值（摘要 ≤ 200）；浏览器：session-host.test.ts 用包了一层的 `client` 让服务端放过、浏览器兜底拦住（该 harness 的缺省 `report` 会 throw，这里不记浏览器诊断所以不触发）；三种合法效果的构造函数用例。界面层由 session-host 单测断言键，渲染由已有 composer 说明承担，没有 e2e 能区分新旧文案 |
| 构造函数与类型 | slash-effect.test.ts：空串抛 `RangeError`、对照 `isText`；类型对照靠 `bun run typecheck` |

变异检查（提交后再改，恢复用 `git show HEAD:<文件> > <文件>`）：
- 删 botsBuild 的复制：build 与场景 11 红。
- build 里的 `check` 换成宽松副本：坏输入表驱动用例红。
- 去掉复制后的 `collectCopyRange` 核对：空种子目录、node_modules 段用例红。
- 去掉重复 id 检查；“目标已存在就跳过”替代字节比较；去掉 `uploadPathProblem`：各自的用例红。
- notice 的 `text` 放宽成 `Unknown`；效果校验放宽成全收：服务端与场景用例红。
- 去掉服务端 `report` 调用；摘要不截断：用例红。
- `summarizeContributions` 不数预设：cli 与 dom 用例红；去掉 en 的 `_one` 键：locales 测试红。
- 否定断言（“缺文件不进包”“按需文件不进请求”“0 不写键”）都要有变异证明不是空过。

## 7. 验证

1. 合入前跑一次：`bun run test:affected` 之外指名 plugin-sdk/build-plugin.test.ts、bots-build.test.ts、pack.test.ts、plugin-package.test.ts、template.test.ts、examples/scenarios/11-bot-preset.test.ts、src/sdk/、src/architecture.test.ts、src/plugins/bots/、src/plugins/agent/session-host.test.ts 与 sessions.test.ts、src/cli/cli.test.ts、packages/nb-plugin-format、vitest 的 src/plugins/plugins；`bun run typecheck` 三段（vue-tsc 内存不够加 `NODE_OPTIONS=--max-old-space-size=6144`）。长验证前看负载。
2. e2e：合入前 1 个文件 `e2e/plugin-authoring.e2e.ts`（作者从 create 到 build 到 dev 的真实流程），起点先跑基线；要消除的不确定性只有“新步骤没误伤没有预设的插件”。不新增 e2e。plugins.e2e.ts 只在没有预设的插件摘要文字有变化时才跑，预期不变。实施中改动后只重跑覆盖改动的文件与失败项。
3. 第三方冒烟（S7，不进仓库）：`bun run build:sdk` 出 tarball；在 /tmp 全新目录 `prox bun add -d <tarball>`，`nbooke create` 一个空插件，复制 proofreader，依次：`nbooke build`（dist 有 preset/、清单 hostFeatures 含 `bots.presets`）；删头像再 build 应失败并写明字段；建一个空的 memory 目录应失败；`nbooke pack` 看 zip；`nbook plugin install` 装进临时状态根；确认服务端 `logs/` 里诊断 `slash-effect-invalid` 的实际出现形式，README 照实写。
4. 界面：`nbdev dev start`（run_in_background）起开发服务，装上构建出的示例，新建 bot，发 `/proof`；再临时让命令返回 `{value: {kind:"notice", text: 42}}`，看到新文案、服务端日志有诊断；Lab 的英文 390 市场行截图。
5. 未验证：不调真实模型（场景用 fakeEndpoint）；macOS 与桌面版；npm 发布后 `nbooke create` 拿到的 SDK。

## 8. 测试分工

不分。6 个中小切片、无大型 e2e，主会话自己写；场景 11 与构建测试跟设计绑在一起，不交子代理。

## 9. 不做与风险

不做：周期任务、程序化新建 bot、主动发话（F13，只在文档写“眼下没有”）；`nbooke create --kind bot`（F16）；同预设两个 bot 同名的处理（F17，产品取舍）；主干 SDK 用预发布号（版本是纯数字三段，见 verification.md）；进程内测试世界（F08，决定 3）；插件页显示运行时预设不可用的原因（决定 2）；CLI 与界面摘要拼接的合并（F6，成本高于收益）。
风险：
- `/bots` 是兼容承诺：只放 `botPreset`、常量与类型，闭包由 surface.test.ts 钉住；字段以后加要走 `hostFeatures` 的 `bots.presets/<字段>`（GUIDELINES.md:36）。
- 构建与运行时同一份 `check`：靠坏输入表与变异检查防分叉。
- `ContributionBuild` 输入加 `plugin` 碰 skillsBuild 的签名：它不读这个字段；改完跑 Skill 相关用例。
- 效果校验放在服务端出口：直接调内核 `SessionApi.runSlashCommand` 的测试（如 slash-commands.test.ts）不经它，第三方进程内测试要自己断言 `isSlashEffect`（README 写明）。效果失败与内核自己的 `slash-command-invalid-output` 共用一条码和文案，两者对用户都是“已执行、结果没有显示”。
- 效果失败时 `written` 可能已写入：诊断注明，用户文案不引导重试。
- 示例头像是二进制，进 Git 要小；pack 的 `isShippedExampleFile` 会随包带上，符合预期。
- 与别的 Task 交叉：t38（通用预设）、t36 都读写 bots.md；S0 前先看它们是否已改，避免编号冲突。
- README 同时是应用内 Agent 读的 `docs://builtin/sdk/`（pack.ts:360-364），措辞要对第三方作者成立。
- 市场行单行省略号可能吃掉新增项：截图后交开发者定。

## 10. 已确认的决定与待开发者看的两处

已确认（2026-12-12 按推荐）：(1) 不导出 `agentKey`、`botsContract`；(2) 运行时预设不可用的原因进插件页，拆后续 Task；(3) 第三方测试工具只改文档、用 `buildPlugin` 自检，`pluginWorld` 作后续候选；(4) 不加 `nbooke create --kind bot`；(5) 最低版本不在代码里写死数字；(6) 构建不核对 `profile` 指向。
本稿新增、请开发者过目：
- A. 效果校验放服务端出口（审查 F3），不是浏览器；它不动内核与合同，代价是直连内核的测试不被拦，靠 SDK 的 `isSlashEffect`。
- B. 决定 5 与审查 F7 的调和：README 写自查办法而非“见变更记录”，数字由发版的人补。
发版：S0 至 S6 合入后开发者决定时机与版本号；发版提交里补 README 的最低版本数字。我不改版本、不推标签、不发布（调查见 verification.md）。

## 11. 审查处理 → 计划节

| 审查 | 处理 | 计划节 |
|---|---|---|
| F1 notice 文字读不出仍静默 | 模式里 notice 文字收紧；兜底也不清“正在执行” | 3.4；第 6 节变异“text 放宽成 Unknown” |
| F2 文案是作者口径 | 改为“已执行，但结果没有显示”，中英两份 | 3.4 文案 |
| F3 诊断只在 console | 校验与诊断挪到服务端出口；浏览器只兜底；README 写去哪看 | 3.4、3.6、第 10 节 A、verification.md 第 2 节 |
| F4 摘要次序与窄屏 | 紧接 profiles；英文 390 Lab 场景 | 3.5、第 7 节第 4 条 |
| F5 复数键 | zh `_other`、en `_one`/`_other`、`ENGLISH_ONE`、非零 dom 用例 | 3.5、第 6 节 |
| F6 | 不改 | 第 9 节“不做” |
| F7 最低版本靠前、不指向 CHANGELOG | README 第一段自查办法 | 3.6、第 10 节 B |
| F8 README 结构与返回值 | 重排；补 reject、void、文字引用；分工说明 | 3.6 |
| F9 harness 与用例 | 服务端用例传收集型 `report` 先断言；补 later、null、文字不可读；变异加去 report、不截断 | 3.4、第 6 节 |
| B1 构建与安装复制范围不一致 | 复制后用 `collectCopyRange` 核对 | 3.3 第 6 步、verification.md 第 2 节 |
| B2 重复 id 与幂等 | 重复 id 报错；按目标字节判 | 3.3 第 1、5 步 |
| B3 验收缺口与 dev.test.ts | 共用坏输入表、变异；旧形状兼容用例；dev 改由 build-plugin.test.ts | 3.3、第 6 节 |
| B4 `botPreset` 定义位置 | 定义在 shared/preset.ts，sdk 只再导出；exports.md 断言 | 3.1、3.2、第 6 节 |
| B5 叶子与 `check` 形状 | preset-files.ts 叶子、`field`；闭包守卫；“打进 build.js”的准确说法 | 3.1、3.3 |
| B6 种子文件名 | `uploadPathProblem` | 3.3 第 4 步 |
| B7 构造函数与第三方断言 | 拒空串；导出 `isSlashEffect`；类型对照靠 typecheck | 3.4、3.6 |
| B8 tsconfig.web.json | 排除 proofreader，bots.ts 视 tsc 结果 | 3.2 |
| B9 摘要计数与旧客户端 | 0 不写；旧形状可读用例 | 3.5、第 6 节 |
| 另：t38 与 /bots 字段 | 沿用现有字段，可冻结 | 第 1 节 |
