---
标签: [state:inject]
别名: ["额度弹层", "Codex Usage Popover"]
---

# CodexUsagePopover

“Codex”视图输入框旁的“Codex 额度”按钮打开的弹层（[`agent/external-sessions.md`](../../../../../../../docs/specs/agent/external-sessions.md) 输出 23）：不离开对话就看得到还剩多少。外框、玻璃底与贴着按钮定位由输入框给，这里只有内容。

## 布局

宽 280px，视口更窄时留出两边各 16px。上面一行标题与刷新按钮，下面是 [`CodexUsage`](CodexUsage.md)。

## 交互

- 打开就取一次最新的，手里有上次的就先画上次的；刷新按钮再取一次，取的时候它转圈。
- 打开后焦点在弹层上，Tab 到刷新按钮；Esc 关上，焦点回输入框；焦点移到弹层外也关。切到别的窗口不关。

## 数据

```ts
type Props = {
    /** 最近一次取到的全貌；还没有为 null。必填、受控。 */
    overview: CodexOverview | null;
    /** 正在取。必填、受控。 */
    loading: boolean;
    /** 时刻写成月日时分。必填。 */
    formatTime: (at: number) => string;
};

type Emits = {
    /** 打开时一次，之后每点一次刷新一次。 */
    refresh: [];
    /** `escape`：按了 Esc；`blur`：焦点移到了弹层外。 */
    close: [reason: "escape" | "blur"];
};
```

没有插槽，不外露方法。

## 隐藏通道理由

- `state:inject`：经 `useAgentPageText()` 取宿主注入的翻译端口。
