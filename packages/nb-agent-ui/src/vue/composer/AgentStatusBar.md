---
标签: [state:inject, env:portal, env:global]
别名: ["状态栏"]
---

# AgentStatusBar

输入框下面一行小字。行为合同见 [`conversation.md`](../../../../../../docs/specs/agent/conversation.md) 输出 15–18、45 与 [`agent-conversation-view.md`](../../../../../../docs/specs/ui/agent-conversation-view.md) 的“状态栏”。

## 布局与交互

- **两边**：数据项（上下文圆环与百分比，不知道窗口时只有绝对数；用量：累计 tokens 与缓存命中率；费用：未知时不显示，0 写“免费”；这两项都是 [`AgentUsageTrigger`](AgentUsageTrigger.md)，点开同一张明细看输入、输出与精确费用；模型与推理档，一行文字；宿主加的项）按设置的边与次序画，任一项都能在左边或右边。缺省（没有设置）是左边上下文，右边用量、费用。
- **提醒**：跟在左边的数据项后面：运行阶段与用时、等重发（“重发 a/m，N 秒后”；请求已发出、`resumeAt` 为 null 时写“正在重发 a/m”；与气泡里的 [`AgentRetryNotice`](../stream/AgentRetryNotice.md) 是同一个数据，那一行滚出视口时这里是唯一提示）、等批准或回答、正在停止（超过 10 秒提示工具没有响应）、费用告警、断线，以及宿主经 `ctx.reminders` 给的提醒（见下）。提醒类总显示，不受设置影响。Agent 模式与审批模式不在这里标，看输入框工具栏的控件。
- **窄时收项**：放不下时先收右边、从前往后，右边收完再收左边的数据项、从后往前；提醒不收，都收完还放不下时左边整块裁掉多出的部分。收起的项都进右边最前面的“…”，悬停按呈现顺序写它们的文字（上下文写百分比或绝对数，宿主的项只有标题）；上下文收起时圆环的“打开上下文详情”跟着收起。收起的项仍在页面里（不可见、不占位）用来量宽度，量到的自然宽度记着，放宽后据此判断放不放得下；提醒那一块不收缩，量的是自然宽（宿主提醒那一组被截断时，量的是不截断时的宽度，见下）。还没量到宽度（首次渲染、没有布局的环境）时不收；量到宽度 0 的项（组件还在加载、加载失败、没有内容）不占位、也不占间距，不参与计数。收起的槽贴着状态栏左缘脱离文档流，不撑出横向滚动；右边没有项、也没有收起时不画右边那一块。宿主的项渲染抛错时只这一项不画（`RenderGuard`），状态栏其余项照常。右键菜单关闭后焦点回到打开前的元素（点到菜单外时不抢）。
- **右键**：给了 `statusLine` 时，在状态栏上右键弹出勾选菜单，列目录里全部的项（宿主的项后面标“插件”，悬停写说明），最后一项“状态栏设置…”。点一项发 `toggle`，点设置发 `openSettings`。不给 `statusLine` 时不弹，浏览器的右键菜单照常。

## 宿主提醒

`ctx.reminders`（`{id, text, action?: {label, disabled?, busy?}}[]`）里的每一项画成提醒块里的一小块：警示色、按数组顺序并排、不收进“…”。行为合同见 [`agent-conversation-view.md`](../../../../../../docs/specs/ui/agent-conversation-view.md) 的“宿主提醒”与验收 51。

- **动作**：有 `action` 的块整块是一个按钮（`data-status-reminder-action`），点击发 `actReminder`。`disabled` 时点击无效，只置 `aria-disabled`、不用原生 `disabled`（键盘仍能聚焦读到原因）；`busy` 时前面显示转圈、置 `aria-busy`，点击同样无效。没有 `action` 的块只是文字。
- **窄时**：断线、等重发、费用告警这类提醒按自然宽度保留，不压、不裁；宿主提醒那一组放不下时自己截断：每块里的文字用省略号收尾（`data-status-reminder-text`，`text-overflow: ellipsis`），动作词（`data-status-reminder-label`）不收缩，所以按钮总看得见；多块放不下时后面的块先收（收缩权重大得多），收到 0 宽才轮到第一块。给这一组的宽度是整行去掉断线等提醒、左边第一项、“…”与间距后剩下的，经 `max-width` 样式给（纯函数 `hostReminderRoom`，[`status-line.ts`](../../status-line.ts)），所以右边的项先收进“…”、上下文留着；但不低于 120px（至少放得下第一块的动作词），左边第一项很宽（例如把“模型”排在第一位）时，那一项连同右边的项一起收起，提醒不被挤成 0 宽。量宽不受截断影响：自然宽度 = 这一组现在的宽度加上各块文字被截掉的部分（`scrollWidth` 与可见宽度之差），避免收项来回反复。
- **出现与消失**：`TransitionGroup`（`acv-reminder`，带 `appear`）只过渡透明度，`--motion-fast` 与 `--ease-layout`，不做宽度动画（提醒块的宽被量出来用于收项）；`prefers-reduced-motion` 下没有过渡。第一块提醒出现时（提醒块与这一组随它一起新建）也淡入，与消失对称；消失的那块在退出期间保留位置，其它块不跳。
- **播报**：常驻的 `role="status"` 区（`data-status-live`，`sr-only`）在同一个会话里提醒增减时读：出现的读它的 `text`，消失读“已处理”，同一次更新里既有消失又有新增时两句连着读（“已处理，<文字>”）。换会话（`ctx.session.id` 变了）时整套提醒是被换掉的，不是处理了或新出现，不播。写新一句前先把区域清空、等页面更新后再写，所以连着两次同一句读屏也会再读。断线、等重发这类提醒已经把整行占满、宿主提醒整块被裁掉看不见时不播（没有布局的环境按看得见算）。
- **焦点**：按钮有焦点时它消失，发 `focusComposer`，焦点回到输入框；焦点不在它身上时不动焦点。

## 数据

```ts
type AgentStatusBarProps = {
    ctx: AgentConversationContext;
    registry: AgentViewRegistry;
    /** 用户的状态栏设置（`{order?, visible?, side?}`，见 status-line.ts）；不给按缺省显示。 */
    statusLine?: StatusLineSetting;
};

type AgentStatusBarEmits = {
    (e: "inspect"): void;
    (e: "toggle", id: string): void;
    (e: "openSettings"): void;
    /** 点了宿主提醒的动作；宿主决定做什么（视图转成 `reminder.act {id}` 的 action）。 */
    (e: "actReminder", id: string): void;
    /** 按钮有焦点时它随提醒消失：请视图把焦点放回输入框。 */
    (e: "focusComposer"): void;
};
```

`interaction.canInspectContext` 为真时圆环与缓存命中能点，发出 `inspect`，视图打开上下文详情。视图不自己计时，用时按 `ctx.now` 算。目录（内置四项加注册表 `statusItems` 里宿主的项）与显隐、次序、边的解算，以及窄时收哪几项，在 [`status-line.ts`](../../status-line.ts)，设置页与宿主用同一份。每一项由内部零件 `AgentStatusItem` 画。没有插槽、没有 expose。

## 状态

没选会话（`ctx.session` 为空）时不画数据项，提醒项照常。

## 隐藏通道理由

- `state:inject`：翻译端口，同视图里的其它零件。
- `env:portal`：右键菜单渲染到 `body`。
- `env:global`：`ResizeObserver` 量状态栏与各项的宽度（没有它的环境不收项）；右键菜单挂着时在 `document` 上监听外部点击。
