---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.profile-settings
owners:
  - packages/neuro-book/src/plugins/agent
---

# Profile 设置（“岗位”一组）

## 目标与非目标

给用户一个看和改 Profile 的地方：哪些 Profile 能用、不能用的原因，每个 Profile 用什么模型、能用哪些工具，以及新建、打开、删除自己写的 Profile。界面上把 Profile 叫“岗位”，把 Skill 叫“本领”。

不承诺：

- 不做 `settingsSchema` 表单、按 Profile 的压缩设置、按 Profile 的 Skill、插件 Profile 的启用与停用。
- 不做“复制内置 Profile”：内置的依赖插件内部模块，复制出去打包不过。
- 不按 Profile 定审批模式：全部新会话用同一个“新对话的审批模式”（[`permissions.md`](permissions.md) 输出 22）。
- 改动不改变已打开会话的模型：它是新会话的初值（[`contributions.md`](contributions.md) 输出 13）。工具从下一次模型请求起生效（同上输出 4）。
- MCP 工具按服务器分组不在这里定。

## 术语与参与者

- **提供者**：贡献工具的插件。Agent 插件自带的工具显示为“内置”。
- **绑定**：设置项 `nbook.agent.toolBindings` 里这个 Profile 的 `{added, removed}`。
- **Profile 设置**：设置项 `nbook.agent.profileSettings` 里这个 Profile 的 `{model?, role?}`。
- **模型看到的工具**：工具集（[`contributions.md`](contributions.md) 输出 4）按交给模型的名字去重之后的结果，同名的先出现者胜出（[`harness/runtime.md`](../harness/runtime.md) 输出 15）。

## 输入与前置条件

- 设置窗口的 page 分区（[`settings/settings-window.md`](../settings/settings-window.md)），放在“Bot”一页（`place: "bots"`）、接在各个 bot 下面，只有用户层。`toolBindings`、`profileSettings` 两项归这个分区。
- 用到的远程方法与事件见 [`sessions.md`](sessions.md) 的远程合同：`profiles`、`toolCatalog`、`createUserProfile`、`deleteUserProfile`、`profileCatalogChanged`。
- 模型与角色来自模型服务的快照与变更事件（[`models/service.md`](../models/service.md)）。

## 输出与可观察行为

**整页**

1. 一张卡片，标题“岗位”，标题右边“新建岗位”。每个 Profile 一行，点开后详情就地展开；进来时都收着，同时只开一个，再点一次收起。卡片窄于 600px 时，工具行与控件改成上下排。
2. 每行是图标、名称，名称下面写用什么模型、几件工具、几样本领；有问题时改写问题，行尾写“不可用”或“有错误”。跟随默认时写跟到的那个角色，还不知道跟到谁时不写模型。可选的在前，`hidden` 的在后并标“后台”。每行是一个按钮，读屏能听到开着还是收着。
3. 详情自上而下：说明、key 与来源（内置、插件名、“我写的”）、问题全文、模型、工具与下面各节，用户级的末尾有“打开文件”“删除”。
4. Profile 级的问题（不可用、有错误）在详情里写全文、可以选中复制；字段级的在这一行标题后加图标，并把说明换成问题，行高不变。

**模型**

5. 模型一行列“跟随默认”、模型角色（带图标）、可用的模型，依次排列。说明写跟随默认时用哪个角色。选“跟随默认”时删掉这个 Profile 设置里的 `model` 与 `role`；选角色只留 `role`，选模型只留 `model`。文件里两个都有时按 `model` 显示。别处“缺省跟着一项用途、也能单独选”的设置（拆节拍，[`plot.split`](../plot/split.md) 输出 13）用同一份选项与说明。
6. 绑定的模型或角色已经用不了（模型停用或被删、没有凭据、角色不在或未绑定）时，选项里仍列出它并标“不可用”，这一行按字段级问题提示。
7. 模型服务不在时，模型一行停用，说明写“模型服务不可用”。
8. Profile 没有自己的审批模式。旧设置文件里这个 Profile 的 `approvalMode` 读得进来、不生效，下次写这个 Profile 时去掉。
9. Profile 声明了 `modelNeeds`，解析到的模型缺看图、缺思考、或上下文窗口小于 `minContext` 时，模型一行按字段级问题提示。不拦选择。模型的窗口未知时不算小于；模型找不到时只提示不可用，不提示缺什么。

**工具**

10. 工具一节列模型看到的工具，按提供者分组，内置在前。组头有折叠箭头、组名与个数，折叠状态不保存。一个工具一行：名字、等级（读、写、执行）、一句说明（放不下时截断，全文在提示里）。Agent 插件自带的工具说明来自界面文字，别的插件的取声明里给人看的 `summary`（按界面语言），没写时取说明的第一行。
11. Profile 必需的工具标“必需”，不能去掉。其余的“×”去掉，立刻写入，可访问名称带工具名与 id。
12. 绑定或 Profile 要求里有、现在不存在的工具列在最后一组“已卸载”：绑定加的能移除，Profile 必需的只标“必需”。
13. 这个 Profile 在绑定里有项时显示“恢复默认”，点了删掉这一项。绑定的 `added`、`removed` 都空时不留这一项。
14. “添加工具”打开不挡页面的窗口：可搜索，按提供者分组，只列打开时还没开的工具，每行“+”，点过变“−”。改动留在窗口里，“完成”时一次写入，没有改动直接关，“取消”不写；选了还没完成就关窗时，先问是否放弃。写入中按钮停用；失败时留在窗口并写原因。收起这一行、点开别的，或这个 Profile 消失时窗口关闭。
15. 窗口里，和已开工具同名的工具写明“加入后换掉已开的同名工具”，完成时同一次写入里加新的、去掉旧的。已开的同名工具是 Profile 必需的时，这一行停用并写明原因。
16. 开回 Profile 本来就有的工具时从 `removed` 删掉，不写进 `added`。
17. 有错误、从未成功的 Profile 没有工具一节；之前成功过的按上一次成功的显示。没有工具的后台 Profile 没有这一节。

**写入**

18. 改了就写，没有保存按钮。写入按排队的顺序进行，每次在写的那一刻对设置当时的值求改动，只动这一个 Profile：连点、改不同 Profile、另一个窗口同时写都不互相覆盖。别处抢先写时重算一次，仍冲突算写入失败。
19. 回执之前页面显示这次改动的结果；写入失败时回到设置里的实际值，并走窗口的写入失败通知（对话框的“完成”除外，见输出 14）。
20. 这一层不能写（`writable` 为假）时，所有写入控件停用，“打开文件”照常可用。

**用户级 Profile**

21. “新建岗位”只问名字，中文就行，这个名字就是岗位在各处显示的名字（规则见 [`contributions.md`](contributions.md) 输出 18）。建好后点开它那一行，状态是“有错误”也点开；设置窗口留着，不在它背后打开文件。要改源码点这一行里的“打开文件”：文件在编辑器里打开，设置窗口关上。已有同名的在新建窗口里报错。
22. 新建的文件一次写成：过程中目录里不出现空文件造成的错误项。骨架只依赖 SDK 的 `@notnotype/nb-plugin-sdk/agent`，不改就能打包成功。
23. “删除”先确认，确认文字写明不能恢复、用它的会话会变成只读。删除后焦点落在补位的下一行，没有下一行就到上一行，不替用户点开它。
24. 目录变了（新建、改坏、修好、删除、工具增减、连接恢复）页面都重取，点开的 Profile 消失时不改开别的。

25. “可派的子代理”一节：工具一节下面，Profile 有 `agent_spawn` 时才有。样子与工具一节相同：按来源分组、一行一个 Profile（图标、名字、“推荐”、说明），Profile 声明里没有、用户加的标“我加的”；每行能去掉；“添加”打开同样的窗口，列出不在白名单里、可用的 Profile；有改动时“恢复默认”。写入 `profileSettings[key].agents: {added, removed}`，规则与时序同工具绑定（输出 14–18）；两个数组都空时不留这一项。推荐由 Profile 声明，这里不能改。白名单里的 Profile 已被删除或不可用时显示一行警告，能去掉；自己派自己、互相派不拦，由深度上限兜底。
26. “Skill”一节：可派的子代理一节下面，样子与它相同：按来源分组（我的 Skill 在前、各插件一组、内置在后，见 [`skills.md`](skills.md) 输出 34）、一行一个 Skill（图标、名字、说明），未初始化的标出；声明 `"all"` 的列出 Skill 目录里的全部，每个能去掉，去掉的收在最后一组“已去掉”，能加回；只声明了几个的，“添加”列出不在白名单里的 Skill，用户加的标“我加的”；白名单里已不在目录的收在“已删除或不可用”，能去掉；有改动时“恢复默认”。写入 `profileSettings[key].skills: {added, removed}`，规则与时序同工具绑定（输出 14–18）；两个数组都空时不留这一项（[`skills.md`](skills.md)）。
27. “表情包”一节：Skill 一节下面，行、分组、添加与恢复默认同 Skill 一节；每行是第一个常用表情的缩略图、显示名、说明与表情数，写入 `profileSettings[key].stickers: {added, removed}`（[`stickers.md`](stickers.md) 输出 19）。
28. **全局对象一行。** 工具一节里，同一个全局对象（[`contributions.md`](contributions.md) 输出 25）的方法合成一行：名字是对象名，等级列只写各方法里最高的一档，悬停的说明列出每个方法与它的等级；说明是对象声明的界面说明（[`contributions.md`](contributions.md) 输出 25 的 `description`）；“×”去掉、窗口里“+”加回、恢复默认、计数（“开着 N 个”）与“已卸载”都按对象算，一个对象算一个。Profile 的工具里没有 `eval` 时这一行照样列出，说明换成“要先加入 eval 才用得上”，带与页面上别的字段问题相同的警示图标。
29. **按对象存绑定。** 去掉对象行写进这个 Profile 绑定的 `objects.removed`，加回时从中删掉（Profile 本来没有这个对象时写进 `objects.added`）；动对象行时同时删掉这个对象的方法在 `added`、`removed` 里的旧条目。
30. **打开时定位。** 设置窗口带 `focus` 打开这一页（[`settings/settings-window.md`](../settings/settings-window.md) 输出 15）、`focus` 是某个 Profile 的 key 时，列表数据到了之后点开它、滚到眼前（`hidden` 的照样）；认不出的 key 忽略，点开的不变。“Bot”页的“岗位”一行用它（[`bots/bots.md`](../bots/bots.md) 输出 17）。

## 状态与转换

| 状态 | 页面 |
|---|---|
| 目录或工具目录加载中 | 卡片里一个转动的指示加一句说明 |
| 读失败 | 卡片里写原因，加重试 |
| 有目录 | 输出 1 到 24 |

时序与寿命：

- 页面先订阅 `profileCatalogChanged`，再取目录与工具目录：两步之间发生的变化不会漏。事件与 `onResync` 都重取两份，晚到的旧结果被丢掉。
- 页面关闭时释放订阅。写入队列里已发出的写入照常完成。
- 窗口打开期间目录变了：候选不刷新，完成时的改动对当时的设置值求值；这个 Profile 没了就关闭，改动丢掉。

## 副作用与数据

只写 `toolBindings`、`profileSettings` 两个设置项（用户层）与 `<状态根>/user/profiles/` 下的入口文件。删除只删入口文件，它导入的本地文件留着。没有回收站（[`workspace/files.md`](../workspace/files.md)）。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `invalid-name` | 名字不合规则 | 新建窗口原位说明 |
| `exists` | 已有同名文件 | 新建窗口原位说明，不覆盖 |
| `not-found` | 要删的文件已经不在 | 当作已删除，重取目录 |
| 设置写入失败（`conflict` 等） | 见 [`settings/configuration.md`](../settings/configuration.md) | 窗口通知；窗口原位说明 |

## 边界与兼容

页面只读写上面列出的设置项，服务端照旧按这两项算工具集与模型缺省，不读页面状态。绑定加了 `objects` 之后，旧版本读到带它的 `toolBindings` 时按不符合 schema 的值处理（[`settings/configuration.md`](../settings/configuration.md)）：降级之后整张 `toolBindings`（所有 Profile 的增减，不只对象绑定）在旧版本里都不生效。设置文件里手写的值按同一套规则显示；页面不改写它没动的 Profile。

## 验收与 Smoke

- 新建 Profile、给它去掉一个工具、绑模型，新建会话用它发一条：请求里的工具集与模型都变了；再改坏文件，页面标“有错误”，会话继续用上一版；修好恢复；删除后会话只读。
- 两个窗口同时改不同 Profile、同一 Profile 的不同字段，都不丢。
- Smoke：开发服务里打开设置窗口“Bot”页的“岗位”一组走一遍上面的流程。

## 实现合同

- **公开入口**：设置窗口的 `profiles` 分区（`nbook.agent` 的 web 入口登记）；远程方法 `toolCatalog`、`createUserProfile`、`deleteUserProfile` 与事件 `profileCatalogChanged`（`nbook/plugins/agent/shared/remote`）；`nbook/plugins/agent/shared/profile-tools`（`profileToolIds`、`visibleToolIds`、`userProfileAddress`）与 `shared/model-needs`（`modelNeedGaps`）。
- **owner 与依赖方向**：页面与两个设置项（`toolBindings`、`profileSettings`）的写入归 `nbook.agent` 的 web 端，写入经设置服务；Profile 目录与用户级 Profile 文件归服务端的 Profile 打包；模型列表与能力经模型服务插件的 `shared/contracts`，不深导入。
- **关键不变量**：
  - 页面与服务端用同一个 `profileToolIds` 合成工具集，同名按先出现者胜出（`profile-tools.test.ts`“工具集”“改绑定”）。
  - 写入在写时按设置里的当前值重算，冲突重试一次，仍冲突就回到实际值；别的 Profile 与同一 Profile 的别的字段不被覆盖（`profile-page.dom.test.ts`“别处抢先写了”）。
  - 目录先订阅后取，晚到的旧结果不盖新的（`profile-page.dom.test.ts`“目录”）。
  - 新建经同目录的唯一临时文件再链接成入口：同名只有一个成功，不覆盖、不留临时文件（`profiles.test.ts`“输出 18”）。

## 证据

- 批准依据：开发者 2026-11-07 确认的计划（`.agents/works/w00032-agent-integration/tasks/t05-profile/plan.md`）与评审板三轮决定；单行列表（输出 2）依据 [t29 的计划](../../../.agents/works/w00032-agent-integration/tasks/t29-ui-polish-after-t15/plan.md)，开发者 2026-11-16 确认计划并批准晋升。；全局对象一行与按对象存绑定（输出 28、29）依据 [w00033 t03 计划](../../../.agents/works/w00033-page-agent/tasks/t03-ui-guide/plan.md)（开发者 2026-11-26 确认），行的样子依据 [t03 的决定 5](../../../.agents/works/w00033-page-agent/tasks/t03-ui-guide/README.md)
- 批准依据：并进“Bot”页、一个岗位一行就地展开（输出 1 到 4、21、23、24、30）：开发者 2026-12-22 对设置定稿 `set-rest` v5 的答复（“整体过八页”），经 Orca 协调者转达（[w00066 t15](../../../.agents/works/w00066-workbench-redesign/tasks/t15-ide-finish/settings-impl.md)），取代单行列表与左右两栏。
- 批准依据：输出 30 依据 [w00043 t21](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/README.md) 的“决定”，开发者 2026-12-02 批准晋升，逐句核对见 [`promotion-check-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-check-front.txt)。
- 实现入口：[`profile-page.ts`](../../../packages/neuro-book/src/plugins/agent/web/profile-page.ts)、[`ProfileSettingsPage.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/ProfileSettingsPage.vue)、[`profile-bundles.ts`](../../../packages/neuro-book/src/plugins/agent/backend/profile-bundles.ts)；输出 30：`ProfileSettingsPage.vue` 的 `focus` 监听与 `takeFocus`（`profile-page.ts` 交给组件）
- 合同测试：[`profile-page.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/profile-page.dom.test.ts)、[`profile-view.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/profile-view.test.ts)、[`profiles.test.ts`](../../../packages/neuro-book/src/plugins/agent/profiles.test.ts)；输出 30：`profile-page.dom.test.ts`（“列表到了才取走”“认不出的 key”两组）、[`bot-settings.e2e.ts`](../../../packages/neuro-book/e2e/bot-settings.e2e.ts)（“Bot”页的“岗位”一行点过去）
- Smoke：[`agent-profiles.e2e.ts`](../../../packages/neuro-book/e2e/agent-profiles.e2e.ts)
