---
标签: [state:local, state:inject]
别名: ["委托单", "确认卡", "Delegates"]
---

# AgentDelegates

委托单（docs/specs/bots/delegates.md）：一位 bot 全部聊天派出去的活，点一件钻进去看经过、在确认卡里拍板、停掉、再试与追问。纯受控：活、经过与等你拍板的事项都由宿主给，组件只画、只发 `AgentDelegatesAction`。聊天输入框上面只管当前这一场的那一条是 `AgentWorkTray`。

## 布局与交互

- 占满父元素，白纸底色（`--panel-surface`），正文居中封顶 740 像素，窄于 460px 时收紧内边距并允许头动作折行、不产生横向滚动。根上写 `data-agent-delegates` 与 `data-delegates-view`（`list`、`item`）。
- **清单**：按状态分三组（`data-delegates-group`）：“需要你”（等你拍板的）、“进行中”（在做与没成的：没成的要你决定接不接着做）、“已关闭”（停掉与做完的），组名靠左、计数纯灰字右对齐，空的组不画。采用开放宣纸行（去硬外框与满屏胶囊），行间内缩发丝线在悬停时淡出；一件一行（`data-delegate`，按钮）：极简状态点/13px 暖琥珀旋转环/轻勾、标题、第二行（近况与浅灰内联来源聊天）、右侧纯暖橙“去处理”文字提示、时间与轻箭头；390px 窄屏收起行内来源与时间，把空间让给近况。整行柔和暖底悬停，点了发 `work.show`。
- **看一件**（`detail` 不为 null，`data-delegate-detail`）：
  - 头：两层结构（`<nav data-delegate-breadcrumb>` 包住顶行返回与次行主标题）——顶行左侧是轻返回 `‹ 委托单`（`data-delegate-back`，发 `work.show` null），顶行右侧是“停掉”（`data-delegate-stop`）、“再试一次”或“接着做”（`data-delegate-again`）、“在会话里看”（`data-delegate-view-in-sessions`，`actions.viewInSessions` 为真时）、“打开会话”（`data-delegate-open-session`，`i-lucide-arrow-up-right`）；次行是 18px 粗体大标题（`aria-current="page"`）；第三行是无胶囊状态、时间与来自哪一场（`data-delegate-chat`，发 `delegates.openChat`）。头不滚。
  - 经过（`data-delegate-steps`）：最早的在上，在做的那一条是暖琥珀圆点；下面是无框浅纸结果卡（`data-delegate-result`），若末条步骤文字与结果卡完全相同则自动去重，避免复读。
  - **确认卡**（`data-delegate-asks`）：`asks` 不空时画在经过下面，是停靠区（`AgentDock`）的同一套向导：一次一张，有几件时能翻；答复发 `input.submit`。答完一张焦点到下一张，最后一张答完到追问框。
  - 追问（`data-delegate-reply`、`data-delegate-send`）贴底：`Enter` 发送、`Shift+Enter` 换行，发 `work.followUp`。发出去了清空，没成时原话留着，原因写在上面（`data-delegate-problem`）。换看另一件时清空。
- 焦点：从清单点进来到返回按钮，返回时回到原来那一行；焦点本来不在这里时不抢。

## 数据

```ts
type AgentDelegatesProps = {
    view: AgentDelegatesView;
    /** 确认卡里画 Markdown 与表单用的组件；不给时用包里的缺省。 */
    renderers?: AgentViewRenderers;
    locale?: AgentLocale;
};

type AgentDelegatesEmits = {
    (e: "action", action: AgentDelegatesAction): void;
};
```

类型 `AgentDelegatesView`、`AgentDelegateView`、`AgentDelegatesAction` 见 `src/types.ts`。

## 状态

- 还在读写“正在读派出去的活…”；读不到写原因与“重试”（`delegates.retry`），已经读到的照列；一件都没有写“还没有派出去的活”。
- 看一件时经过还在读、没有经过，写法同 `AgentWorkTray`；`busy` 时按钮转圈、追问发不出去。

过渡：换面时旧的一面先淡出，新的一面淡入并移 12 像素：钻进去从右边来，返回从左边来；确认卡出现时从下浮出，答完淡出；首次挂载不播。减少动效时令牌为 0。

## 不支持

- 不能从这里新派一件活，没有筛选与搜索。
- 不画自己的审批样式：确认卡与聊天里的停靠区是同一套。

## 隐藏通道理由

`state:inject`：`provideAgentView`（翻译端口与渲染组件，交给确认卡里的向导）。`state:local`：写到一半的追问；进出的方向；返回时焦点给哪一行。
