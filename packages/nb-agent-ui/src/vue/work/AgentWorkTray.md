---
标签: [state:inject]
别名: ["派出去的活", "Work tray"]
---

# AgentWorkTray

bot 聊天里输入框上方安静的一行待处理与派活汇总（docs/specs/agent/conversation.md 输出 83）：平时只占一行（如“1 件等你 · 2 件在做”），与正文和输入框同宽居中；不再自带展开清单、看一件与就地追问，这三项统一由 [`AgentDelegates`](AgentDelegates.md) 接管。纯视图：活与状态由宿主给，这里只画一行汇总、发 `work.toggle` / `work.show` / `work.dismiss`，并在需要就地作答时在 `dock` 插槽里展开停靠区（[`AgentDock`](../wizard/AgentDock.md)）。

## 布局与交互

- 外形是贴着输入框上方的一行浅底细边条（高 36px，无重投影、无卡套卡），宽封顶与正文及输入框对齐（`var(--acv-column-max, 780px)`），窄至 300px 时预览文字先截断，件数完整保留。
- **汇总**（`data-work-summary`，整行按钮）：依次写“N 件等你”“N 件在做”“N 件没成”（以 `·` 分隔），为 0 的不写；主对话自身的待处理数经 `extraWaiting` 合并进“N 件等你”，不在输入框上方叠两行；都不在等、不在做时写“N 件都完了”，右边一个“收走”（`data-work-dismiss`，发 `work.dismiss`）。`dismissed` 为真且没有任何等你处理的事项时不画这一行。
- **点一行去哪里**：
  - `inlineExpandable` 为真（存在选择题、模式切换、单次非改稿/非设定审批，或主对话自身审批）时：发出 `work.toggle {open: !inlineOpen}`，由对话视图就地展开或收起停靠区；
  - `inlineExpandable` 为假（等你处理的是派出去的改稿/设定入库，或只有进行中/已完成/失败的活）时：发出 `work.show {id}`（优先第一件在等的活，或唯一一件未完成的活，否则 `null` 打开委托单清单），由宿主进入委托单。
- **就地停靠区**（插槽 `dock`）：仅在 `inlineOpen` 为真时画在原位取代汇总行，由卡片头自身的收起按钮承担折叠，避免同时出现两枚收起按钮。

## 数据

```ts
type AgentWorkTrayProps = {
    tray: AgentWorkTrayView;
    locale?: AgentLocale;
    /** 主对话自身（非子代理）挂着的待处理件数，并进“N 件等你”。默认 0。 */
    extraWaiting?: number;
    /** 最紧要一件等你处理的事的简短预览。默认空串。 */
    preview?: string;
    /** 点击是就地展开停靠区（true）还是进入委托单（false）。默认 false。 */
    inlineExpandable?: boolean;
    /** 就地停靠区是否展开着。默认 false。 */
    inlineOpen?: boolean;
};

type AgentWorkTrayEmits = {
    (e: "action", action: Extract<AgentViewAction, {type: `work.${string}`}>): void;
};

type AgentWorkTraySlots = {
    /** 展开的就地停靠区（AgentDock）。 */
    dock?(): unknown;
};
```

根上写 `data-work-tray` 与 `data-work-tray-state`（`summary`、`inline`）。

## 状态

- 一件活都没有时宿主不画它（`AgentConversationView` 改画 `AgentDock`）。
- 悬停改变背景与边框色，使用 `--motion-fast` 与 `--ease-layout` 过渡；不做位移动效。

## 不支持

- 不在托盘内展开活的清单、看一件的经过或就地追问（统一由 `AgentDelegates` 承接）。
- 不画消息流里的“派出去 N 路”批活折叠条。

## 隐藏通道理由

`state:inject`：翻译端口（`provideAgentText`）。
