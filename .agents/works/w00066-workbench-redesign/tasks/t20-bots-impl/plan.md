# 实施计划：消息与 Bot 第一批

定稿：worktree `w66-t15-ide-finish` 的 `.local/ide-finish/bots/`（`index.html`、`report.md`、`shots/`），开发者 2026-12-20 选“就按它做”。分支 `notnotype/w66-t15-bots-impl`，从 `notnotype/w66-nomodel-impl` 末尾切出；`no-model` 与 `bots-chat` 的既有功能与测试不回退。

## 合同（planned，已写进主工作区）

| Spec | 改了什么 |
| --- | --- |
| [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) | 输出 2 列表只剩联系人；输出 37、43 bot 主对话里后代事项与子代理入口改由“派出去的活”承担；输出 57 新加“收着，一组头像”“展开，一个 bot 一行”“浮动窗的窄与宽”，旧的标删除；新输出 82“会话”视图、83 派出去的活、84 经过的说法；验收 29–32 |
| [`bots/view.md`](../../../../../docs/specs/bots/view.md) | 输出 2 第二行的次序；新输出 10 添一位 Bot |
| [`ui/workbench-layout.md`](../../../../../docs/specs/ui/workbench-layout.md) | 输出 50：入口带竖排最多 6 格、常驻的视图段、展开收起按钮在底段、展开时顶行右端给视图段；输出 51：浮动窗展开时“回到停靠”在顶行最左 |
| [`workbench/views.md`](../../../../../docs/specs/workbench/views.md) | 输出 21：`persistent`、位置的 `head` 与 `guest` |

## 和现行 Spec 不一样的（逐条）

1. 侧轨上 bot 头像一直在：切到“会话”视图时也在（常驻的视图段）。现行是侧轨只借给当前容器。
2. 收着时去掉新对话、最近会话、“全部 bot”“会话历史”；展开收起按钮从视图段最上面挪到底段，展开时底段不藏。
3. 展开后去掉底部“Bot / 会话”导航与会话一页；会话面板挪进单独的“会话”视图。
4. 入口带竖排最多 6 格（现行只按高度放不下才进“更多”）。
5. 展开时顶上一行：左边入口带、右边视图段的按钮（搜索多于 8 个才出、加号）。现行是入口带一行、下面再一行搜索。
6. bot 一行的第二行改成“等你点头、在做、有新话、最近一句”四选一，写活的标题或件数。
7. bot 主对话里不画子代理入口，后代事项不进停靠区，都进输入框上面“派出去的活”那一条；子会话与普通会话照旧。
8. 新增“会话”视图、经过的人话转写、在主对话里追问一件活、名单上的加号。
9. 浮动窗展开时“回到停靠”在顶行最左。
10. 命令“搜索会话”改成揭示“会话”视图。

## 接口够不够（先查的结论）

- 列派出去的活：现有 `tree({sessionId})` 与 `treeChanged` 够（主对话就是根；标题是 `name`，状态、当前一步、等你的事项 `pending`、`runs` 的收口都在）；没成的原因按 `runResult` 取（第一次画到时，同一次运行只取一次），停掉不分谁停（审查第 2 条）。会话视图对每个有主对话的联系人各订一份，只在视图可见时订。t19 设计的 `owned` 查询等多场聊天时再加。
- 名单第二行的件数与标题：`activity` 给在跑、等你的会话与根；要标题时对有动静的根取 `tree`（同一份订阅管理器）。
- 经过：现有 `path({sessionId})` 读子会话的路径，取工具调用；只在“看一件”时读，`treeChanged` 时节流重读。
- 停掉：`abort` 带 `runId`，这件活与它此刻在跑的后代各停一次。再试、接着做：与输出 9 的“继续”同一条路（没有留着的话 `start`，有留着的话 `resume`），从会话宿主里抽成按会话 id 调的函数。
- 追问：现有子会话上的 `send`（空闲）与插话（在跑），以用户身份，不带 bot 档的拒绝挂着的事项。在做时追问并进原来那一轮、结果回主对话；空闲时与再试的结果不回，写成已知限制（t19 的缺口 5 `followUp` 等多场聊天时做）。
- 加号：bots 远程已有 `presets`、`create`；归属提供者合同加可选的 `presets()`、`create(presetId)`，bots 浏览器入口实现。

所以这一批不改服务端，只改浏览器端与合同。

## 切片

### W 工作台：侧轨（`plugins/workbench`）

- `VIEW_RAIL` 声明加 `persistent`；`ViewRailPlacement` 的 `rail` 加 `head`、`guest`。
- 右轨状态：当前容器借不出视图段时，找区域里声明常驻的视图（入口顺序最前），按收着借给它、标 `guest`；这样的视图总加载（`standbyViews` 加上它）。
- `guest` 的展开请求：外壳先切到它的容器（现有切换），再按原路请求展开。
- `WorkbenchToolStrip`：竖排最多 6 格（多于 6 个露 5 个加“更多”，当前容器总在外面）；展开时顶行加 `head` 元素在右端，入口带按剩下的宽排；底段在展开时不藏。
- 浮动窗：展开时“回到停靠”在顶行最左（看 `WorkbenchFloatRailHandle` 与 nb-agent-ui 的自绘头怎么分工后定改法）。
- 测试：`layout-doc-store` 与 `WorkbenchToolStrip` 现有测试旁加常驻、6 格、`head` 的用例；Lab 的 `WorkbenchSurfaceFixture` 场景。

### U nb-agent-ui：名单与派出去的活

- `AgentMessagesSegment`：收着只有 bot 一组（与“+N”），展开收起按钮进 `foot`；`guest` 时不画当前竖条。去掉新对话、最近会话、全部 bot、会话历史。
- `AgentMessagesList`：只有联系人；顶行送进 `head`（搜索按钮多于 8 个才出、加号）；搜索整行换输入框；收起按钮在 `foot`。行的第二行吃新的 `status` 字段（等你点头、在做、最后一句）。
- 加号的浮层：`AgentAddBot`（纯视图，数据与建立由宿主经属性与事件给）。
- `AgentWorkTray`（新）：汇总、清单、看一件（经过、结果、动作）。`AgentConversationView` 加一个 `tray` 属性：有它且有活时，视图把自己的 `AgentDock`（同一个实例、同一份状态）放进 tray 的汇总下面，不拆事项（审查第 9 条）；子代理入口由宿主不给；追问时输入框带一个标签、只发文字（斜杠菜单与附件不出），发出走新动作 `work.follow-up`。
- 各组件同名 `.md`、dom 测试；Lab 场景（14 件、等你、没成、看一件、追问、英文、390 宽）。

### A 应用：`plugins/agent` 与 `plugins/bots`

- `dispatch.ts`：按根管 `tree` 订阅（计数借用、可见时订、30 秒后释放）；把树换成“活”（直接子会话，状态 wait、run、fail、stop、done，第二行、时间、等你的事项）。
- `step-phrase.ts`：输出 84 的转写表；`work-steps.ts`：读子会话 `path` 取工具调用、合并相连同类。
- 会话宿主：bot 主对话交出 tray 数据；`work.follow-up` → 子会话 `send`/插话；停掉 → `stopRun`；再试 → `resume`。
- 消息视图：去掉会话一页与收着的新对话、最近会话；联系人的 `status`；加号经提供者的 `presets`、`create`，建好打开。
- “会话”视图 `nbook.agent.session-groups`（`SessionGroupsHost.vue` + 组件）：分组、筛选、搜索、新对话、点一行回到消息视图摊开那件活、“在会话里看”的定位与标记。命令“搜索会话”改去这里。
- 消息视图声明视图段常驻。
- `plugins/bots/web/plugin.ts`：提供者加 `presets`、`create`。
- 文案键中英各一份。

### 各段要改或要跑的既有测试（审查第 16 条）

- W：`e2e/workbench-side-rail-segment.e2e.ts`（展开按钮位置、键盘顺序）与它用的 `src/web/testing/sample-views.ts`（样例视图的展开按钮也画进底段）、`workbench-side-rail.e2e.ts`、`workbench-containers.e2e.ts`（右栏多一个入口）、`web/state/layout-present.test.ts`、`default-tree` 相关单测、`WorkbenchToolStrip` 的 dom 测试。
- U：`nb-agent-ui` 的 `AgentMessages.dom.test.ts`、`AgentConversationView.dom.test.ts`、`AgentDock.dom.test.ts`、`AgentSessionPanel.dom.test.ts`；`e2e/lab-agent-ui.e2e.ts`。
- A：`messages-model.test.ts`、`owner-providers.test.ts`、`bots.test.ts`、“搜索会话”命令的测试；`e2e/agent-messages-rail.e2e.ts`、`agent-messages-float.e2e.ts`、`agent-conversation.e2e.ts`、`agent-slash-commands.e2e.ts`、`text-selection.e2e.ts`、`workbench-scenes.e2e.ts`、`bots-chat.e2e.ts`、`no-model.e2e.ts`、`agent-subagents.e2e.ts`。
- 每段提交前跑覆盖它的那几个文件，不把既有 e2e 的改动压到最后。

### E 测试与验收

- 单测：`dispatch`、`step-phrase`、`work-steps`、`messages-model`（status）、提供者的 `presets`/`create`。
- 既有 e2e 跟着改定位：`agent-messages-rail.e2e.ts`、`agent-messages-float.e2e.ts`、`bots-chat.e2e.ts`、`no-model.e2e.ts`（只改设计变了的那几处；行为不改）。
- 新 e2e `bots-dispatch.e2e.ts`（假模型端点）：一轮派 14 件、一件等批准、一件失败后再试、看一件与追问、停掉；两个窗口里审批被别处答掉；“会话”视图点一行回到聊天、拖到左栏；12 个 bot 与加号。
- 真实页面截图：1600×900、1366×768，亮暗两色，和定稿同画面并排，存主工作区 `.local/w66-t15-bots-impl-shots/`。
- 门禁：相关单测、`typecheck`、`governance:check`、`docs:check`；重任务用 `scripts/cli/heavy.ts --slots 1`。

## 先后与提交点

W → U → A → E；每个切片一个以上提交，过了相关单测与类型检查再提交。上下文到七成时停在提交点压缩。

## 不做

另开聊天、展开的第二第三层、外来的 Agent 聊天、自己写一个 Bot 的新流程；这几处不摆按钮。消息流里“派出去 N 件活，做完 M 件”那一行折叠（定稿有）不在这一批：子代理卡片照现行画。

## 风险

- 审查与处理：[`evidences/plan-review-opus.txt`](evidences/plan-review-opus.txt)、[`evidences/plan-review-disposition.md`](evidences/plan-review-disposition.md)。
- 常驻视图段改了“视图段只借给当前容器”的假设：焦点交接、拖动冻结、浮出归位都按“借着的那个视图”判，要逐个核。
- `AgentDock` 放进 tray 后的焦点与读屏播报、按会话记的展开状态。
- 既有 e2e 依赖旧的收着按钮（新对话、全部 bot、会话历史）的用例要改成新入口，不能删掉它们守的行为（打开、揭示、焦点）。
