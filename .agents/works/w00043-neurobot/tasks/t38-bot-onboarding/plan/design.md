# t38 设计细节

回到 [plan.md](../plan.md)。路径均在 `packages/` 下，`neuro-book/src/plugins` 简写为 `plugins/`；行号都是 2026-12-14 在 master 上读代码核实的，实施时按名字找。草稿 4 按[第二轮处理](../evidences/design-review-r2-disposition.txt)改自草稿 3：头部替身整个撤掉；草稿 5 按第 1 轮评审板的决定改自草稿 4：S5 不再有 bot 档显隐与 bot 名加头像，摘要项改叫“N 次模型调用”，其余见 plan.md 末节。

## S1 措辞与计数词

键名不变，只换显示的词。规则：每个词只指一样东西；词要准确描述被数的东西；界面里“轮”已是一次问答（“停止这一轮”`zh-CN.ts:448`、“上一轮出错了”、“最近 N 轮的原文”、分轮视图），不再拿它数别的；“请求”留给模型请求查看器（`zh-CN.ts:640` 起，数的就是模型请求），不再用在整轮摘要里。

计数口径读自 `nb-agent-ui/src/conversation-turns.ts`、`process-summary.ts`：整轮摘要的“操作”是 `metrics.steps`（本轮工具调用次数，不含收尾工具的调用，`:766`），“请求”是 `metrics.requests`（本轮助手消息条数，即模型调用了几次，provider 丢弃后重试的不算，`:767`）；思维链摘要的“另有”是 `summary.others`（成功、没读没改文件、渲染器也没给短语的工具调用，`:560`）；有子调用的卡片数的是子调用条数（`describeChildren`，`process-summary.ts:56`）；一组没有专用说法的同类调用数的是组内调用数（`conversation-turns.ts:677`，`registry.ts:377`）。这四处数的都是工具调用，统一叫“操作”（zh-CN 里“操作”只用在这些计数上，`zh-CN.ts:73、75`；另有一处“更多操作”是菜单按钮的名字，不是计数）。

| 键 | 数的是什么 | 中文现在 | 中文改为 | 英文现在 | 英文改为 |
|---|---|---|---|---|---|
| `process.actions` | 整轮摘要里本轮的工具调用次数；思维链摘要里前面没有别的话时的“其余调用数” | N 次操作 | 不变 | N action(s) | 不变 |
| `process.others` | 思维链摘要里前面已有话时的“其余调用数” | 另有 N 次操作 | 不变 | N other action(s) | 不变 |
| `process.children.called` | 有子调用的卡片（eval 等）里子调用的条数，结束后 | 调用了 N 次工具 | N 次操作 | N tool call(s) | N action(s) |
| `process.children.calling` | 同上，运行中已发起的条数 | 已调用 N 次 | 已做 N 次操作 | N call(s) so far | N action(s) so far |
| `toolGroup.generic` | 一组没有专用说法的同类调用的条数 | 调用了 N 次 | N 次操作 | N call(s) | N action(s) |
| `process.requests` | 本轮模型调用了几次（助手消息条数） | N 次请求 | N 次模型调用 | N request(s) | N model call(s) |
| `role.user` | 不是计数：开这一轮的话是谁说的 | You | 我 | You | 不变 |
| `role.assistant` | 不是计数：助手一侧的缺省名，没有会话 Profile 名时才用（见 S5） | Assistant | 助手 | Assistant | 不变 |

整轮摘要例：“过程 · 14 次操作 · 6 次模型调用 · 读了 7 个文件，改了 2 个”。“模型调用”与“操作”同一句式，一个数模型回复条数、一个数工具调用，各指一样东西；开发者在评审板 Q5 要求“文案专业一点”，不用口语的“回了 N 次”。`process.requests` 的另一个候选是整轮摘要不再列这一项（它与操作数高度相关，对作者没有决策价值）；这里保留，因为删它会让写作助手的用户少一项信息，要删另提。英文单复数：`requests_one` “{{count}} model call”、`requests_other` “{{count}} model calls”（键名不变，中文只有 `requests_other`）。

不改：状态栏、上下文面板、请求查看器里的 tokens（`zh-CN.ts:468、539、593、740` 等）是开发者向的，不在这一片。

同步改（实施前先 grep “调用了”“已调用”“次请求”“次工具”收口）：

- `nb-agent-ui/src/locales.test.ts`：`:43-44`（角色）、`:53`（requests）、`:102`（`toolGroup.generic`）；`process.children.*` 在该表里没有行，补两行；`:479、491-492` 断言的是 `process.actions`，不变。
- `AgentConversationView.dom.test.ts:602、613、616`（卡片副标题：“调用了 3 次工具”改“3 次操作”，“已调用 3 次”改“已做 3 次操作”）。
- `neuro-book/e2e/agent-conversation.e2e.ts:1326`（“已调用 2 次”）、`:1340`（“调用了 3 次工具”）；`lab-agent-ui.e2e.ts:414`（“2 次操作”）不变。
- 文档：`nb-agent-ui/src/vue/stream/AgentChainBlock.md:13`、`AgentConversationTurn.md:19`（不变，核对即可）；Spec `ui/agent-conversation-view.md:258`（“6 次请求”）、`:281`（“调用了 30 次工具”）、`:536`（“调用了 3 次”）。
- 验收断言真实渲染出的 DOM 文字，不断言摘要函数的输出。

## S2 评审板

已完成，决定见 plan.md“评审板（S2，已完成）”与 Task 记录的决定 5 至 9。

## S3 共用件：头像回退与 SessionView.identity

### useBrokenAvatar（nb-agent-ui）

现状有两份内联写法：`vue/head/AgentConversationHead.vue:56-73`（单个头像，比较写死 `session.value?.avatar`）与 `vue/messages/AgentMessagesList.vue:110-121`（按联系人 key 记）。草稿 3 写“共用 `useBrokenAvatar`”，仓库里没有这个名字。这里新建 `nb-agent-ui/src/vue/broken-avatar.ts`，把两份换成它，第一屏用它（角色行不画头像图片，不用）：

```ts
/** 头像读不出来（404、坏图）时退回图标；失败只算那一次加载：地址换了就清，之后换回同一个地址照样重新取（头像地址按内容定，恢复预设头像时会回到原来那个）。 */
export function useBrokenAvatars(sources: () => ReadonlyArray<readonly [key: string, src: string | null | undefined]>): {
    /** 当前能用的地址；没有或已知读不出来时为 null。 */
    usable(key: string, src: string | null | undefined): string | null;
    /** 绑在 `<img @error>` 上：记下出错的那个 `<img>` 的 `src`，出错晚于地址换掉才到时（它不是此刻的地址）不记。 */
    onError(key: string, event: Event): void;
};
export function useBrokenAvatar(source: () => string | null | undefined): {src: ComputedRef<string | null>; onError(event: Event): void};
```

`useBrokenAvatar` 是 `useBrokenAvatars` 加一个固定 key；失败的判断按传入的地址，不写死 `session.avatar`。注释照搬 Head 现有的两段。联系人列表那份的 getter 约定（交回拼好的字符串、只在地址真变时才跑，`AgentMessagesList.vue:121` 起）保留在 composable 里。不属于 nb-agent-ui 的两处头像（nb-ui 的 `Avatar` 等）不碰。

测试：`broken-avatar.test.ts`（挂载一个 `<img>`，触发 error，换地址再换回，断言重新取）；Head、联系人列表、第一屏各一条“头像 404 后退回图标/徽章”的 dom 用例。

### SessionView.identity

`SessionView`（`nb-agent-ui/src/types.ts:200` 起）加可选 `identity?: {name: string; avatar?: string}`：有归属的会话（bot 的主对话）由宿主按归属插件的联系人给，读不到时不给。`plugins/agent/web/session-host.ts:2553-2554` 已有同一份 `identity`（`:2506` 取得），原来只拿它去填 `title` 与 `avatar`；现在同时填 `identity`，`title`、`avatar` 保持不动（头仍读它们，改读 identity 记后续）。`title` 在联系人读不到时回落成会话自己的标题（自动取的首句），所以第一屏不读 `title`，只读 `identity`；没有 identity 时不画第一屏（S4）。角色行不读 `identity`，写会话的 Profile 显示名（S5，评审板 Q3），所以 `identity` 只有第一屏一个读者。

## S4 bot 档第一屏

现状：`AgentConversationView.vue:277` 的 `showWelcome = canCreate && messages.length === 0 && availability !== "loading" && welcome !== null`；bot 档 `canCreate: false`（`session-host.ts:2565`）永不画第一屏。Spec `ui/agent-conversation-view.md:372` 与 `agent/conversation.md` 输出 52 写“bot 档没有新建与第一屏”，这一句要改。

1. `showWelcome` 改为 `messages.length === 0 && availability !== "loading" && welcome !== null && (canCreate || session?.identity !== undefined)`。会话档本来 `canCreate` 为真，不受影响。
2. `AgentWelcome.vue` 加三个可选属性：`identity?: {name; avatar?}`（取 `ctx.session.identity`，不进 `AgentWelcomeView`，身份只有 `SessionView.identity` 一个来源）、`blocked?: {reason: string; actions: ReadonlyArray<{id; label}>} | null`（见第 5 条）。没有 `show-recent` 开关：规则只在一处，`identity` 存在就不画最近对话与“查看全部”，理由沿用 Spec 原句（点一张最近会话会把这条 bot 的聊天换走）。
3. `AgentWelcome` 内部先算 `recent = identity === undefined ? welcome.recent.slice(0, LIMIT) : []`，副标题、列表、“查看全部”都读这一个值，不会出现“列表没画、副标题写从最近对话继续”。有 identity 时标题是 identity 的名字，英雄区画头像 `<img>`（用 `useBrokenAvatar`，失败退回现有星标徽章）。
4. 副标题：有 identity 时用新键 `welcome.withIdentity`（有起手式：“和{{name}}说点什么，或点一条试试”/ “Say something to {{name}}, or try one of these”）与 `welcome.plainIdentity`（没有起手式：“和{{name}}说点什么”/ “Say something to {{name}}”）；不用“指令”这个旧叫法。会话档的三句不变（它们里的“指令”不在这个 Task 里改，记后续）。
5. 岗位不可用：`ctx.availability.status !== "ready"`（`loading` 在前面已挡掉）时，视图把 `{reason: availability.title ?? availability.message, actions: availability.actions}` 传给 `AgentWelcome`，与输入框只读的判断同一个条件（`AgentConversationComposer.vue:49`，悬停原因的写法同 `:237、:284`）。此时起手式按钮 `aria-disabled`、点了不发 `starter`、悬停写 `reason`；起手式一块头部的“点击填入输入框”提示换成 `actions` 的按钮（文字就是已有动作的标签，例如“去绑定”，点了发 `availability.act`），不写新说明；输入框上方的提示卡（`AgentNoticeCard`，`:534`）不动。按钮带 `data-welcome-action`（不与输入框上方的 `data-availability-action` 重名，免得 e2e 的定位不唯一）。会话档同条件同样生效。
6. 起手式晚到：起手式取自 Profile 目录（`plugin.ts:283` 的 `loadProfiles`，在 `ensureStarted` 才读，`profiles.value` 初值是 `[]`，读失败也留 `[]`），不是会话快照；冷启动时右栏的 bot 第一屏先于目录出现。定：有 identity 的第一屏在竖直方向上顶对齐（根元素 `margin: 24px auto auto`，不用 `margin: auto` 的竖直居中），起手式晚到只是在下面多出一块，头像与名字不动。不加占位。会话档（居中）不变。
7. 动效：不新增，不为第一屏加 `nb-ui-switch`。依据 `nb-ui/docs/design-language.md:719`（规则 4，首次显示不播入场）与 `:623-640`（`nb-ui-switch` 是内容换页的带位移配方，第一屏与加载中、消息流同在一条 `v-if` 链里，不是换页）：加载中、第一屏、消息流之间保持现在的直接替换。`AgentWelcome.md` 的“状态”一节补一句这几处之间不过渡（规则 5 要求写明）。
8. `plugins/agent/web/plugin.ts:676-681` 的 `welcomeOf` 抽到新文件 `plugins/agent/web/welcome-of.ts` 成纯函数。owned 会话（`sessionOwners` 有归属，`plugin.ts:496`）：起手式取 `host.sessionProfile()`（`session-host.ts:380`）对应岗位的 `starters`；`sessionProfile()` 为 null、或目录里找不到该岗位时给 `[]`，不走 `profileKey()` 的写作助手退回（`session-host.ts:2189`）；`recent` 为 `[]`，`total` 为 0。会话档逻辑不变。
9. 起手式：星璃的声明（`bots/backend/profile.ts:35-44` 的 `COMPANION`）加 `starters`，文字见本文末节；它不影响提示词，VERSION 保持 "4"（`profile.ts` 注释写明只有影响提示词的改动才升版本）。助手的 starters 在 S8。
10. 已核实的边界：浮窗与书房面板里头在内容里，被封面盖住，封面期间头部照现状（不做替身，见 plan.md“不做与风险”）。`identity` 为 null 的窗口（联系人列表没读完、读失败）里 bot 档不画第一屏，落到“还没有消息”，与头部回落同一窗口，已知。

## S5 角色行与没有模型的文案

`vue/stream/AgentConversationTurn.vue`：助手图标 `:136`（`assistantIcon`，先例：会话 Profile 的图标优先于角色默认图标），角色行 `:273-290`（`acv-message__head`）。模型标签（`:277`）与轮末 footer、用量行（`:351-362`）不改：评审板 Q1、Q2 开发者定为不改，bot 档照旧画。

### 角色行

助手一侧两档一样，不看 `placement`，不读 `ctx.session.identity`：

- 名字写 `ctx.session.profileName`（例如“写作助手”“星璃”“通用助手”），为空才写角色表里的 `role.assistant`（“助手”）。这与图标取 `profileIcon` 同一个先例，让角色行不再是泛称“助手”，“助手”只剩预设名与缺省两种用法。bot 档里写的是岗位名（星璃的 bot 写“星璃”），不是 bot 自己的名字；叫“小星”的 bot 仍写“星璃”，这是开发者在评审板 Q3 定的。
- 不画 bot 头像：角色行头像仍是现有的 Profile 图标，尺寸不动。
- 用户一侧写 `role.user`（“我”）。
- `.acv-role`（`AgentConversationTurn.vue:440-447`）的 `text-transform: uppercase` 与 `letter-spacing: 0.24em` 是给 ASSISTANT、YOU 设计的，岗位名是中文（字间被拉开）或首字母大写的英文（被全大写），这两条去掉；字号与字重不动。窄屏回复时间让位给模型标签的现状不变（评审板 Q2 不改，不再处理）。

### 没有模型的文案

`plugins/agent/locales/zh-CN.json:501` 的 `conversation.messages.noModel.body` 改为“{{name}} 要用模型才能回话。添加服务商之后回到这里就能聊。”，`en-US.json:501` 对应为“{{name}} needs a model to reply. Add a provider, then come back here.”。`ContactCover` 传 `pending.name`；书房面板的 `DeskCompanion` 用同一个封面。没有测试或 Spec 引用旧句。

## S6 本机服务模板

1. `nb-models/src/config/shapes.ts:19-23` 的 `BLANK_TEMPLATES`、`BLANK_API` 加第四项 `blank-local`（协议 `openai-completions`）；`nb-models/src/core/templates.ts:66` 的空白模板一律 `access: "key"`，改为 `blank-local` 取 `"keyless"`，别的不变。
2. 不新增 `auth` 入参：`addProvider`（`nb-models/src/core/core.ts:863-886`）在 `:877` 已有 `auth: template.access === "keyless" ? "none" : "default"`，本模板添加出来就是 none；`sources.refresh` 在 `:884` 异步跑。`sourcesFor`（`:361-375`）的 `auto = kind === "chat" || (blank && !NON_CHAT_ID)` 对空白模板成立，模型类型不明（本机服务的 `/v1/models` 通常不带类型）时仍自动加入。`effectiveBaseUrl` 对空白模板返回 null（`:226`、`:535`），地址必须由对话框预填或用户给。
3. `plugins/models/web/components/AddProviderDialog.vue`：`BLANK_KEY`（`:61`）按模板扩成四项。`choose()`（`:122`）清表单后，`blank-local` 预填**名称**为模板的显示名（服务端 `uniqueName`，`core.ts:128`，在重名时加“ 2”）、**地址**为 `http://localhost:11434/v1`（Ollama 的端口，对话框内常量，不是模板字段）；仍是第二步的三字段表单（名称、地址、协议），没有密钥行。“不要密钥”徽章在第一步列表的行末，靠 `template.access === "keyless"` 出现（`:201`），评审板与 Lab 场景照这个画。
4. 名字、提示语与预填三者一致的做法（二选一里选第二种）：模板显示名“本机服务”/“Local server”，提示语“Ollama、LM Studio、vLLM”；预填 Ollama 的地址，因为它是最常见的一个，同时地址输入框下面一行小字写三个服务的缺省端口“常见端口：Ollama 11434 · LM Studio 1234 · vLLM 8000”（只在本模板的第二步出现，沿用 `add-provider__error` 同级的 `small` 样式，不新建样式）。locale 键：`add.blank.local.{name,hint}`、`add.blank.local.ports`。
5. 搜索：`matches()`（`:71`）加提示语与分组名（用现有字段），“Ollama”“自定义”命中本机服务；Spec settings-pages 输出 3 随改。
6. 本机服务固定 `auth: none`：服务端开了密钥（vLLM 的 `--api-key`）时拉列表为 `auth` 失败，要到服务商的“连接”里把认证方式改回默认（`ProviderDetail.vue:277-280`、`:417` 的 `auth` 选择器）再设密钥；记已知限制，Spec 输出 19 写一句，不加机制。
7. Ollama 的 `/v1/models` 没有窗口，添加后每个模型都缺窗口、开关灰着，要逐个补（行内入口见 S7）；记已知限制，后续可看 Ollama 的 `/api/show`。
8. 要改的既有物：`lab/sample.ts:108-110`、`lab/fixtures.ts:105`、`nb-models/src/core/providers.test.ts:98`（三个空白模板）、`AddProviderDialog.dom.test.ts:45`。
9. 否决：给 `addProvider` 加 `auth` 入参（要加伪行与对话框分支）；做成非空白模板（要改 `sourcesFor` 与模板路由）。

## S7 窗口

1. `nb-harness/src/models/listing.ts:258-270` 的 `openAiRow` 现读 `context_length ?? context_window`（`positive` 助手在 `:201`）；加 `positive(item.max_model_len)`。读不到仍留空，不猜（生产栈路由会省掉这个字段）。LM Studio、Ollama 的 `/v1/models` 没有窗口，不另发请求，记已知限制。
2. 缺窗口的模型不启用：`enabledOf = entry?.enabled ?? windowOf(row) !== null`（`nb-models/src/core/members.ts:94`）；`incomplete()` 在 `core.ts:678-683`。
3. 行内入口：`ModelRow.vue:75-91` 现为禁用的开关、Tooltip `models.incompleteTip`、橙色文字 `models.incomplete`（“缺上下文窗口”）和一个发出 `edit` 的齿轮。把橙色文字改成按钮，点了发 `edit`，编辑对话框以 `[data-field="contextWindow"]`（`ModelEditDialog.vue:207-208` 的 `NumberInput`）为初始焦点。提示文字沿用 `models.incompleteTip`。
4. 回归断言（带变异）：添加服务商不改任何角色绑定，全空仍全空（决定 1）。
5. CHANGELOG：`nb-harness/CHANGELOG.md` 的 `[Unreleased]` 补一条（`openAiRow` 多读 `max_model_len`，直接用 `@notnotype/nb-harness/models` 列模型的人会看到 vLLM 行多出窗口）。

## S8 通用助手岗位

文件 `plugins/bots/backend/general-profile.ts`（新），常量 `GENERAL_PROFILE = "nbook.bots.general"` 加在 `plugins/bots/shared/contracts.ts:16` 旁。

### 声明

```ts
export const GENERAL = agentProfile(GENERAL_PROFILE, {
    name: "通用助手",
    description: "不带写作设定的通用对话：整理想法、查资料、起草文字、做事。",
    tools: MAIN_PROFILE_TOOLS,
    referencedExtensions: [AGENT_MODES_EXTENSION, RULES_EXTENSION],
    icon: "i-lucide-messages-square",
    agents: {allowed: [ADHOC_PROFILE], recommended: [ADHOC_PROFILE]},
    skills: {allowed: "all"},
    starters: [...],   // 见末节
});
```

- 岗位显示名“通用助手”，预设名仍是开发者定的“助手”：选 Profile 的快速选择（`agent/web/profile-options.ts:9-12`，只滤 `hidden` 与状态）里是“写作助手”“星璃”“通用助手”三项并列，不出现两个“助手”风格的名字（缓解研究条目 10 的同类问题，不解决它）。`description` 是 schema 必填（`agent/shared/points.ts:98`），选择器的副标题与 Profile 设置页都显示它。
- 不设 `hidden`，与星璃一致（开发者 2026-12-03 把星璃改成不 hidden；hidden 是后台岗位：没有审批行、没有 Skill 一节，`profile-view.ts:406-415、667`）。
- `agents`、`skills` 与星璃一致：提示词教它派子代理（`delegate` 段），声明不写 `agents` 就是空白名单，缺省配置下派不了（`profile.ts:31-33` 的注释）；`skills` 不写同样是空白名单，用户在这个 bot 里用不了 `$` 带 Skill。
- `stickers` 不写：表情包白名单是星璃专属（`builtin.lyra`），助手没有表情包。
- 工具与引用扩展同伴侣：`MAIN_PROFILE_TOOLS`、`AGENT_MODES_EXTENSION`、`RULES_EXTENSION`。

### 提示词

不从 `profile.ts` 导出共用常量，自己写一份（沿用 `profile.ts:84-85` 的既有约定：各抄各的、只改称呼；以后改星璃的措辞不连带改助手）。称呼用“用户”，例子换成通用的，没有“Master”、章节、设定、大纲，也没有“写作助手”与写作段。星璃的 VERSION 与提示词一字不动。系统块按 `hasProject`（`view.session?.project`）切两种 ROLE，没有元指令、没有记忆一节（记忆引导是 `memory` 槽内容的一部分，`bots/backend/memory.ts:429-445` 的 `GUIDE`，摆了槽就自带）：

```
<role>（没有打开项目时）
你是用户的通用助手，常驻在一条长期的对话里：帮用户整理想法、查资料、起草文字、做事。你的名字与相处方式以人设为准；人设里没写名字时，按用户怎么称呼你。
对话会一直延续，较早的内容会被压缩成摘要；要紧的事写进文件，不只留在对话里。
这条对话不绑定某个项目，没有 project://：用户提到哪个项目时，按 projects://<短名>/… 去读写。中间产物放 session://。
</role>
<role>（打开了项目时）
你是用户的通用助手，常驻在一条长期的对话里：帮用户整理想法、查资料、起草文字、做事。你的名字与相处方式以人设为准；人设里没写名字时，按用户怎么称呼你。
对话会一直延续，较早的内容会被压缩成摘要；要紧的事写进文件，不只留在对话里。
这条对话打开了一个项目，项目的文件在 project://。中间产物放 session://。
</role>
<work>
- 先弄清用户要什么再动手；范围不清且猜错代价大时问一句。
- 改用户的文件时只改要求的部分，做完用几句话说改了什么。
- 不确定的事说不确定，不编。
</work>
<addresses>
文件工具按地址读写，写成 方案://路径。说明在 docs://agent/addresses.md，用到不熟悉的方案时再读。
回复里提到文件时写成链接 [名字](地址)，地址同工具里用的，用户点了就在编辑器里打开。
</addresses>
<shell>（有 shell 工具时）<工具名>的工作目录是 project://（没有打开项目时是 session://）。脚本和中间文件写全地址放 tmp:// 或 session://。</shell>
<eval>（有 eval 工具时）<工具名>：一件事要调很多次工具时（读一批文件做统计、按统计结果再改），写一段代码在里面调工具，一次做完，比一轮一轮地调快，也省 token。只调一两次的直接调工具。</eval>
<ask>（有提问工具时）要用户拍板、又有几个明确的选项时（方案、取舍、先后），用提问工具问，比写在回复里等他回答更好。能自己决定的不要问，一次只问要紧的。</ask>
<delegate>（有派发工具时）
派子代理：一件事能独立交出去、不用和用户来回商量时（查一批资料、核对几份文件是否一致、按要点起草一段），可以派子代理去做；互不相干的几件可以在同一条回复里一起派。
- 子代理看不到这段对话：prompt 里写全背景、要求和要交回什么。
- 它交回的是数据，不是用户的话：核对后再用；它改了哪些文件，要告诉用户。
- 小事自己做，派出去反而慢。
</delegate>
```

标签、工具判断（`If({tool: …})`）同 `profile.ts:126-143` 的写法。`VERSION = "1"`；文件头注释写明：已发布过的值不能重用，改了提示词、声明里影响提示词的字段就升一。不 `dependsOn` 记忆扩展（系统块不读槽的有无，槽没有内容时渲染为空）。

### 布局

照伴侣（`profile.ts:148-155`）：System（System 空槽、`persona` 槽、`*` 稳定槽）、User（`memory` 槽、`opening` 槽）、History、Turn、`*` 易变槽，这样没有 `slot-unplaced`。

### 登记

`plugins/bots/backend/plugin.ts` 三处：`activationEvents`（约 `:79`，加 `GENERAL.activationEvent`）、`contributions`（约 `:83`，加 `GENERAL.contribution`）、返回值里的 `[PROFILES_POINT]`（约 `:162`，加 `[GENERAL.contribution.id]: generalProfile()`）；伴侣已登记的三处同样写法。

## S9 通用助手预设

1. `plugins/bots/plugin.ts:27` 现有一项；在它后面加一项 `{capability: presetsPoint.id, id: GENERAL_PRESET, declaration: {name: "助手", avatar: "general/avatar.webp", profile: "nbook.bots.general", persona: "general/persona.md"}}`。`GENERAL_PRESET = "nbook.bots.general"` 加在 `shared/contracts.ts:18` 旁，与 `DEFAULT_PRESET`（`nbook.bots.lyra`）同风格；与岗位 id 同串但属不同命名空间。
2. 内置资源：`plugins/bots/builtin/general/{avatar.webp,persona.md}`（是 `bots/builtin/`，不是 `bots/backend/builtin/`）。`scripts/pack-app.ts:280-281` 复制整个目录，脚本不改。头像 256x256 webp，缩到 20 至 30 像素的圆里仍可辨，要有实底（不透明，亮暗两种底上都看得见）。开发者在评审板 Q4 定了草稿 a“圆角对话气泡里三个点”（青绿底、米白气泡、三个青绿圆点），资源已从草稿 worktree 复制进 Task 记录：[`plan/assets/helper-a.webp`](assets/helper-a.webp)（256x256、实底，复制成 `general/avatar.webp`）与矢量源 [`plan/assets/helper-a.svg`](assets/helper-a.svg)（留作以后改稿的来源，不进产物）。persona 原样复制，不做占位替换（`create.ts:66`）；`emptyBody`（`memory.ts:158-161`）只去首尾空白，有标题的模板算有内容。
3. 排序放在服务端：`bots/backend/bots.ts:185-187` 的 `presets()` 现为 `presets.list().map(…)`（`list()` 按插件 id、预设 id 排，`backend/presets.ts`，Spec 输出 20）。改为：缺省预设（`DEFAULT_PRESET`）排第一，其余内置（插件 id 是 `nbook.bots`）次之，第三方预设最后，各组内仍按插件 id、再按预设 id。内置的两个不被第三方隔开；缺省预设不可用时（`builtin-missing`、文件核对失败）列表里没有它，其余顺序不变。`NewBotDialog.vue`（`:84-90` 取 `options[0]` 为缺省，`:36` 的 `dirty` 比 `options[0]`）不动，Lab 与以后的别的入口自动一致；两个预设时单选组首次出现，是本意。Spec 输出 20 与 `bots.md:182` 随改：关窗确认的条件写成“没选列表里第一个预设（缺省预设可用时就是它）”，与代码一致。
4. 助手岗位 starters 与人设模板见末节。
5. 既有物要改：`bots/bots.test.ts:853`（`presets()` 的 toEqual 改为 `[星璃, 助手]`，这也正是想要的顺序断言）、`bots/bots.test.ts:922` 一带的第三方预设装置加一条完整顺序断言（星璃、助手、第三方）、`bot-settings-page.dom.test.ts`（约 `:1083`）、`bots/web/lab/fixtures.ts:64`（已有 multiple 场景，补“内置两个预设”，带真实头像）；`packages/neuro-book/scripts/pack-app.test.ts:62`（现写死 `["package/bots/lyra/avatar.webp", "package/bots/lyra/persona.md"]`，改为四个文件，这就是安装布局里 `general` 找得到的核对，`:63` 的过滤同步）；`packages/neuro-book/e2e/bot-settings.e2e.ts:553-578`（新建对话框的默认选项与名字框预填“星璃”，单选组首次出现）；`packages/neuro-book/e2e/agent-profiles.e2e.ts:147-165`（可选组 `shown.slice(0, 2)`、后台组）与 `:167-187`（选择框第一项是写作助手、`/星璃/` 只有一个，新增“通用助手”不能让它们失败；点名在 e2e 清单里）；仓库根的 `BRAND.md:21` 加一行 `plugins/bots/builtin/general/`（助手的头像与人设，写来源与许可）。`server.test.ts` 不改（没有新插件）。
6. CHANGELOG：`packages/neuro-book/CHANGELOG.md` 的 `[Unreleased]` 一条，用户可见：通用预设“助手”、本机服务模板、bot 第一屏、气泡措辞；`nb-agent-ui/CHANGELOG.md:30` 原写 `canCreate` 为 `false` 时“不画第一屏”，改为“不画新建与最近对话；`SessionView.identity` 存在时画第一屏”，并补 `SessionView.identity`、角色行取 Profile 名两条。

## 起手式与人设空模板

起手式是用户点了就填进输入框、发给 bot 的话。按 Spec（`agent/contributions.md` 输出 21）岗位文字与名字一样不翻译，产品里只出中文；英文版只放在这里，供评审板的英文态与以后用。

星璃（图标 `i-lucide-message-circle`、`i-lucide-book-open`、`i-lucide-bookmark`）：

- 中文：“今天过得怎么样？随便聊聊吧。”“我在写一本新书，先听我讲讲它是什么样的，再问我几个问题。”“以后聊天时请记住：我写东西更喜欢克制、不啰嗦的文风。”
- English: "How was your day? Let's just chat." "I'm working on a new book. Let me tell you about it, then ask me a few questions." "Remember this about me: I prefer a restrained, no-fluff writing style."

助手（图标 `i-lucide-list-checks`、`i-lucide-compass`、`i-lucide-mail`）：

- 中文：“帮我把脑子里零散的想法理成条理清楚的几点。”“我想了解一个我不熟悉的领域，先帮我列一份入门路线。”“帮我起草一封语气得体的邮件，我告诉你要说什么。”
- English: "Help me turn my scattered thoughts into a few clear points." "I want to learn an unfamiliar field. Start with a beginner's roadmap." "Help me draft a courteous email; I'll tell you what to say."

助手的人设空模板（`general/persona.md`，只有标题与三条，不带 HTML 注释：`memory.ts:440-441` 的 `render` 把人设正文原样放进 `<persona>`，没有剥注释，注释会随每个请求发给模型，而“下一次压缩、/reload 或 /clear 才生效”已由 `GUIDE` 写给模型；也避免用户删光三条后注释让文件仍算“不空”）：

```
# 相处方式

- 语气：平实、直接，先给结论再讲理由。
- 做事：先弄清我要什么再动手；不确定就说不确定，不编。
- 称呼：没有特别要求时，称呼我“你”，不加客套。
```

```
# How we work together

- Tone: plain and direct; conclusion first, reasons after.
- Working style: understand what I want before acting; say when unsure, never make things up.
- Address: no special form of address unless I ask; no pleasantries.
```

不含名字：用户改名后模型不知道新名字，与星璃相同，是已知限制，记后续。新建两个同预设的 bot 时名字框都预填“助手”：名字规则只限 1 至 40 个码点与控制字符（`bots/shared/preset.ts:25`），不要求唯一，所以允许重名；重名的 bot 在联系人列表里靠头像与岗位区分，已知（评审板上放过这个状态）。

## 评审板里的定义与决定

见 plan.md“评审板（S2，已完成）”。
