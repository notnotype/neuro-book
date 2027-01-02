---
标签: [state:inject, state:local, env:clipboard, env:timer]
别名: ["行内历史记录", "Inline AI History"]
---

# MarkdownAiSaid

行内轻舱与单处选区浮条共用的多行完整历史抽屉（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md)）：取消旧版单行截断，多行展示每轮提问、回复或改稿摘要、发送时间、异常状态标签（仅 `stopped` / `failed` 显现，已完成态不刷屏）与纯缩进楷体正文摘录，支持一键复制（使用 `Button` + 剪贴板，不消费已停用的 `CopyButton`）、切会话与新开话题。

## 数据

```ts
interface MarkdownAiSaidProps {
    /** 已完成的对话记录（按先后；抽屉内部默认展示最近在底或按列表展示，打开自动滚到最新）。 */
    said: readonly InlineSaid[];
    /** 正在写、有话排着时不能新建话题或切会话。 */
    renewable: boolean;
    /** 当前会话标题。 */
    sessionTitle?: string;
    /** 可切换的历史会话列表（传空数组时只提供新建话题）。 */
    sessions?: readonly InlineSessionSummary[];
    /** 当前激活的会话 id。 */
    activeSessionId?: string | null;
}

type MarkdownAiSaidEmits = {
    (event: "renew"): void;
    (event: "switchSession", sessionId: string): void;
};
```

## 状态

- 复制成功后按钮文案短暂变为“已复制”并在 1.2 秒后恢复；组件卸载时清理定时器。
- 无历史记录时显示轻量空提示。

## 隐藏通道理由

- `state:inject`：翻译端口。
- `state:local`：最近复制成功的条目 id。
- `env:clipboard`：将选定轮次的回复或改稿文本写入系统剪贴板。
- `env:timer`：复制反馈自动复原。
