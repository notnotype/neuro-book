---
标签: [state:local, state:inject]
别名: ["按 bot 分组的活", "Work groups"]
---

# AgentWorkGroups

“会话”视图里按 bot 分组的派出去的活（docs/specs/agent/conversation.md 输出 82）：每个联系人一组，组里是它的主对话派出去的活。放在会话面板（`AgentSessionPanel`）的 `lead` 插槽里，排在“自己开的”前面。纯受控：组、活与字都由宿主给。

## 布局与交互

- 组头（`data-work-group`，按钮）：头像（没有时写名字的第一个字）、名字；收起时右边写“N 件没完”（为 0 不写）；右端箭头。点了收起或展开（发 `toggle-group`，展开与否受控）。
- 组里给“聊天”这一层留了位置：现在只有主对话，不画小节标题。
- 活的一行（`data-work-row`，按钮）同 `AgentWorkTray` 的清单行：状态图标、标题、第二行、右边时间。做完的多于 4 件时只露 3 件，其余收进“还有 N 件做完的”（`data-work-done-more`，点了展开，组件按组自己记）。点一行发 `show-work`。
- 在做的行悬停或聚焦时右端露出“停掉”（`data-work-row-stop`，与行并列的兄弟按钮），发 `stop-work`。
- `highlight` 指着的那一行标出来（强调色的底、`data-work-highlight`），挂上或变了时滚进可见处；它所在的组收着时先展开（发 `toggle-group`）。
- 读失败的组写原因与“重试”（发 `retry-group`）；还在读写“正在加载…”。

## 数据

```ts
type AgentWorkGroup = {
    key: string;
    name: string;
    avatar?: string;
    state: {kind: "loading"} | {kind: "failed"; message: string} | {kind: "ready"};
    works: readonly AgentWorkView[];
    expanded: boolean;
};

type AgentWorkGroupsProps = {
    groups: readonly AgentWorkGroup[];
    /** 要标出来的那一件；没有为 null。 */
    highlight?: {groupKey: string; workId: string} | null;
    locale?: AgentLocale;
};

type AgentWorkGroupsEmits = {
    (e: "toggle-group", key: string, expanded: boolean): void;
    (e: "show-work", key: string, workId: string): void;
    (e: "stop-work", key: string, workId: string): void;
    (e: "retry-group", key: string): void;
};
```

`AgentWorkGroup` 从包入口导出。

## 状态

一组都没有时什么都不画（宿主只交派过活的联系人）。

## 不支持

- 不排序、不筛选：活按宿主给的次序（状态、再按最近活动），搜索由宿主筛。
- 不画“聊天”这一层的小节标题（要等一个 bot 有几场聊天）。

## 隐藏通道理由

`state:inject`：翻译端口（`provideAgentText`）。`state:local`：哪几组的“还有 N 件做完的”展开着；取不出来的头像。
