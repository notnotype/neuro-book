---
标签: [state:local, state:inject]
别名: ["派出去的活", "Work tray"]
---

# AgentWorkTray

bot 主对话里输入框上面“派出去的活”那一条（docs/specs/agent/conversation.md 输出 83）：收着是一行汇总，点开是清单，点一件是“看一件”（经过、结果、动作）。纯视图：活、状态、经过的字与能做的动作都由宿主算好交进来，组件只画、只发动作（`AgentViewAction` 的 `work.*`）。停靠区（`AgentDock`）由 `AgentConversationView` 放进 `dock` 插槽，画在汇总下面。

## 布局与交互

- 外形是贴着输入框的一张卡（圆角同输入框、细边、轻阴影），左右与输入框对齐，限高（视图高的一半），里面自己滚。
- **汇总**（`data-work-summary`，一个按钮占满一行）：按 `wait`、`run`、`fail` 写“N 件等你”“N 件在做”“N 件没成”，各带状态图标（等你是举手、警示色；在做是转圈、强调色；没成是感叹号、危险色），为 0 的不写；都不在等、不在做时写“N 件都完了”，右边一个“收走”（`data-work-dismiss`，发 `work.dismiss`）。最右是展开收起的箭头。点汇总发 `work.toggle`。`dismissed` 为真时汇总不画（停靠区照画）。
- **停靠区**（插槽 `dock`）：在汇总下面，内容、作答与焦点都是 `AgentDock` 自己的。看一件时不画（审批卡高，会把经过挤出卡外），看的正是等你的那件时照画；汇总里的“N 件等你”一直在。
- **清单**（`open` 为真、没有 `detail`）：一件一行（`data-work-row`，按钮）：状态图标、标题、第二行（`line`，没成是危险色、等你是警示色）、右边的时间。没做完的在前（宿主排好），做完的多于 2 件时收进“做完的 N 件”（`data-work-done-more`，点了展开，组件自己记）。点一行发 `work.show`。
- **看一件**（`detail` 不为 null）：头是返回（发 `work.show` null）、标题、状态与时间；右边“在会话里看”（`actions.viewInSessions` 为真才有）与“打开会话”（`actions.openSession`）。正文是经过（`steps`：最早的在上，一条一个点，在做的那一条点是强调色并写 `data-step-now`，失败的写 `data-step-failed`、淡危险色；你的追问与它的回复用正文色；还在读时写“正在读经过…”，没有时写“还没有经过”），下面是结果（`result`）。最下面是动作：在做时“停掉”，没成“再试一次”、停掉“接着做”（`actions.again`）；`busy` 时按钮转圈、不能点；`problem` 写在动作上面（危险色）。
- 换画面（汇总 ↔ 清单 ↔ 看一件）时内容淡入（`--motion-fast`）；减少动效时直接换。
- 焦点：进“看一件”时焦点到返回按钮；返回时回到清单里那一行（找不到时到汇总）。

## 数据

```ts
type AgentWorkTrayProps = {
    tray: AgentWorkTrayView;
    locale?: AgentLocale;
};

type AgentWorkTrayEmits = {
    (e: "action", action: Extract<AgentViewAction, {type: `work.${string}`}>): void;
};

type AgentWorkTraySlots = {
    /** 停靠区（AgentDock），画在汇总下面。 */
    dock?(): unknown;
};
```

类型 `AgentWorkTrayView`、`AgentWorkView`、`AgentWorkDetailView`、`AgentWorkStepView` 见 `src/types.ts`。根上写 `data-work-tray` 与 `data-work-tray-state`（`summary`、`list`、`item`）。

## 状态

- 一件都没有时宿主不画它（`AgentConversationView` 只在有活时放）。
- 经过还在读、读不到（宿主只给当前一步）、没有结果：见上。

## 不支持

- 不自己算状态、时间与经过的字（宿主按 docs/specs/agent/conversation.md 输出 83、84 写）。
- 不画消息流里的“派出去 N 件活”折叠行。

## 隐藏通道理由

`state:inject`：翻译端口（`provideAgentText`）。`state:local`：“做完的 N 件”展开着没有；返回时要把焦点给哪一行。
