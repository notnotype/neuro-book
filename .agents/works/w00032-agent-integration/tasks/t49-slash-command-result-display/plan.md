# t49 计划：插进对话的消息在对话里显示

## 1. Context

对话视图要能反推出发给模型的 `Message[]`（开发者的准则，2026-12-09 补充：中途插进来的消息要显示，可以把收起的整轮拆成两组）。现状：扩展事件（命令、`mount`、反应写的）在窗口适配器里整条丢掉（`nb-agent-ui/src/kernel-transcript.ts:889` 的 `isExtensionEvent`）；后台任务的回执与插件发的宿主提醒（`hostNotice`）画成收在“过程”里的一行。依据：[README 的决定](README.md#决定) 1、2、5–10，[调研](evidences/research.txt)；Spec：`harness/extensions.md` 输出 35–39、`harness/runtime.md` 输出 135–140、`agent/conversation.md` 输出 51、69、`ui/agent-conversation-view.md` 的信息条目与分轮。

## 2. 技术选型

无。

## 3. 关键设计

### nb-harness：事件声明带显示信息，写入时盖进事件

- `conv(options)`、`ext(options)` 的选项加 `display`：`conv` 缺省显示，`display: false` 不显示（例如每轮的模式提醒）；`ext` 缺省不显示，`display: {label?}` 才显示。`label` 是字符串或按语言给的几份，不收消息目录的文字引用（实施时改：内核不解析文字引用，斜杠命令的标题也是原样交给浏览器解析的；写进日志的标题要能脱离插件的消息目录读，收到引用写诊断 `display-label-invalid`、按没写标题显示，不拒绝装配：与其它装配检查一致，写错一个标题不该让会话打不开；会话作用域的事件声明了显示同样只告警、不显示）。
- 内核写扩展事件时（与位置章同一处，`kernel/dispatch/core.ts` 盖 `position` 的地方）给要显示的事件盖 `display: {label, text, modelVisible}`：
  - `label`：声明的标签原样存；没写时是“扩展 id 的最后一段 · 事件名”（内核不知道插件的显示名）。
  - `text`：`conv` 事件取模型看到的那段文字（扩展的 `render`，没写取 `data.text`，交回 `null` 的不盖章也不显示），`ext` 事件取 `data.text`；不是字符串的不显示并留诊断。这样界面上的字就是模型看到的字。（实施时改：`text` 与 `data.text` 相同时不存，读的一方取 `data.text`，免得每条事件正文在日志里存两份；只有 `render` 改写过的才存，超过 16 KiB 截短、以“…”结尾。）
  - `modelVisible`：`kind === "conv"`。
- 日志格式：事件多一个可选字段 `display`，`LOG_FORMAT` 不变。读代码看，日志校验（`kernel/log/validate.ts` 的 `recordsProblem`）不拒绝多出来的字段；实现第一片先用真实的旧版本读一份带新字段的日志确认。没盖章的旧事件不显示（不回溯）。
- 内核自己的 `hostNotice`（后台任务回执、插件以宿主身份发的提醒）不走声明：一律显示，`modelVisible` 为真。

### nb-agent-ui：适配器出消息，分轮在它那里拆开

- 适配器（`kernel-transcript.ts`）：带 `display` 的扩展事件产生系统消息 `source: "custom"`，带 `label`、`text`（`display.text` 缺省时取 `data.text`）、`modelVisible`；`hostNotice` 改成同一种来源。其余扩展事件照旧不产生消息。
- 分轮（`conversation-turns.ts`）：`custom` 消息不进“过程”，在它的位置把一轮切开：之前的内容是一组（可收起成“过程”摘要，最后的文字作这一组的结果），它自己单独一项，之后是另一组；后一组重新出助手的角色行（决定 10）。两轮之间的照样单独一项。系统提醒（`reminder`）不变，仍收在过程里。
- 画法（决定 9）：信息条目那一行（图标、标题、正文首行；模型看不到的挂“仅你可见”，图标加文字），点开后全文放在下面一张轻量卡片里（淡框、不铺底色，代替现在挂在细竖线上的正文）；正文为空时不可点。展开收起：箭头 `transform` 与卡片高度用 `--motion-move`、`--ease-layout`；新出现淡入。组件文档的“状态”写清。
- `SystemMessageView` 加可选的 `modelVisible`。注册表里“按消息类型与系统来源”匹配那一支没有消费者，Spec 里标明未实现（决定：这一版只有一种外观）。

### neuro-book agent 插件

- 回执的提醒文字本来就是写给模型的，显示出来就是它；标签沿用“后台任务”。不另改。
- `conversation.md` 输出 69 的“不在消息流里显示”改掉。

## 4. Spec 与文档改动

- `harness/extensions.md`：事件声明的 `display`（缺省值、标签、回退）。
- `harness/runtime.md` 或 `harness/session.md`：写入时盖 `display` 的规则与字段形状；旧事件不显示。
- `agent/conversation.md`：输出 51（宿主提醒）、69（命令写的事件）改为显示；插进来的消息拆轮。
- `ui/agent-conversation-view.md`：信息条目两类（收在过程里的提醒 / 插进来的消息）、拆轮规则、`SystemMessageView.modelVisible`、注册表那一支标未实现；顺手改准“信息条目常显”与验收 1 的矛盾（决定 Q11）。
- 组件同名 `.md`：`AgentTurnBlock`（或新零件）的状态与过渡。

## 5. 切片

1. **内核**：探针（旧版本读新日志）；声明选项、盖章、诊断；内核单测（盖章取值、文字引用解析、`render` 交回 null、非字符串、旧日志）。提交。
2. **适配器与分轮**：`kernel-transcript.ts` 出 `custom` 消息、`hostNotice` 改来源；`conversation-turns.ts` 拆轮；纯 TS 单测（真实内核加适配器加 `buildTurns`：两轮之间、一轮中间、空对话、连着几条、提醒照旧收起）。提交。
3. **画法**：信息条目行加卡片正文、“仅你可见”、动效；dom 测试与 Lab 场景（含英文、390 宽）；交付前在开发服务上点一遍。提交。
4. **e2e 与收口**：`agent-conversation.e2e.ts` 加一条（命令写的事件在对话里出现、插件卸载后还在）；后台任务回执在 `agent-subagents.e2e.ts` 的现有用例里断言可见；受影响的 e2e 文件；Spec 晋升核对。

审查：切片 1 碰日志格式，按快速审查（Sonnet）；切片 2、3 是前端，Sonnet。

## 6. 验收映射

写完 Spec 后按新条目编号补；至少：extensions 的 `display` 缺省与回退 → 切片 1 单测；runtime/session 的盖章与旧事件 → 切片 1 单测与探针证据；conversation 输出 51、69 → 切片 2 单测与切片 4 e2e；agent-conversation-view 的拆轮 → 切片 2 单测、切片 3 dom 测试。

## 7. 验证

`bun run test:affected`（nb-harness、nb-agent-ui、neuro-book）；typecheck；e2e `agent-conversation`、`agent-subagents`；Lab 截图（明暗、390 宽、英文）；开发服务上发一条命令、跑一个后台子代理，看出现、拆轮、展开收起的过渡。

## 8. 不做与风险

- 不做按事件类型换组件；不回溯旧日志里的事件。
- 风险：`hostNotice` 改成可见后，后台任务多的会话里对话会变长；按开发者决定 8 处理，收起整轮之外不另做合并。
- 风险：`render` 改写过的 `conv` 事件在日志里多存一份显示文字（与 `data.text` 相同时不存），上限 16 KiB。
- 已知限制：Profile 对 `turn`、`commit` 的改写不进显示文字，界面上的字可能与模型实际看到的有出入；插进来的消息不进读屏的播报区。
