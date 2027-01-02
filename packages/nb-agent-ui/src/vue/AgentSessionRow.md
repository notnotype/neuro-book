---
标签: [state:inject]
别名: ["名单的一行", "Session row"]
---

# AgentSessionRow

名单里的一行，高 28px，只有一行字。会话面板、会话列表、Bot 与名下的聊天、派出去的活、旧外部对话都用它，几处的图标、标题、托管标识与时间才在同一条纵轴上（[`conversation.md`](../../../../docs/specs/agent/conversation.md) 输出 82 的“行的样子”）。

## 布局与交互

- 从左到右：展开箭头的格子、20px 的图标或头像、标题、淡写的一句（`aside`）、托管标识（[`AgentHostMark`](AgentHostMark.md)）、时间、状态灯（[`AgentSessionLamp`](AgentSessionLamp.md)）。右边三列各占固定的宽，没有内容也留着，上下行对得齐。放不下时先截 `aside`，再截标题。
- `level` 每加一层往里缩一格；箭头跟着缩，右边三列不动。
- 等用户的（`status` 是 `waiting`，或 `lit`：下面收着的在等）右半边一层很淡的暖光，不写字。下面展开着、由那一行自己亮时给 `lit: false`，一次等待只亮一行。
- 当前的一行（`current`）是一片柔底，`aria-current`。没看过的标题加重。归档的（`archived`）写“已归档”；只因下级命中才列出的（`dimmed`）弱化；从别处指过来的（`highlight`）标出来。
- 标题的悬停提示是全文，下面接 `summary`；行上不写 `summary`。
- 箭头（`crew`）与打开按钮并列，不嵌套，`aria-expanded`；没有下级时那一格空着。
- `ops` 里的操作平时藏着，悬停、聚焦或菜单开着时出现在时间与灯的位置上，它们让位，托管标识一直看得到；触屏上一直露着。

## 数据

```ts
type AgentSessionRowCrew = {
    open: boolean;
    /** 读屏名，也是悬停提示。 */
    label: string;
    controls?: string;
    /** 落在按钮上的 `data-*`。 */
    attrs?: Readonly<Record<string, string>>;
};
type AgentSessionRowProps = {
    title: string;
    /** 写好的时间；没有为空串。 */
    time: string;
    icon?: string;
    avatar?: string | null;
    initial?: string | null;
    iconTitle?: string;
    /** 由谁托管；不给时那一列空着。 */
    host?: AgentHostView | null;
    status?: AgentSessionListItem["status"];
    /** 不给时按 `status` 是不是 `waiting`。 */
    lit?: boolean;
    summary?: string;
    aside?: string;
    unread?: boolean;
    unreadLabel?: string;
    count?: number;
    current?: boolean;
    archived?: boolean;
    dimmed?: boolean;
    crew?: AgentSessionRowCrew | null;
    level?: number;
    strong?: boolean;
    highlight?: boolean;
};
type AgentSessionRowEmits = {
    (e: "toggle-crew"): void;
    (e: "avatar-error", event: Event): void;
    (e: "click", event: MouseEvent): void;
    (e: "contextmenu", event: MouseEvent): void;
    (e: "keydown", event: KeyboardEvent): void;
};
```

插槽：`mark`（标题后的小标记，例如图钉）、`note`（打开按钮里只给读屏的补充）、`ops`（悬停的操作）。`class`、`style` 落在整行上，其余 attrs（`data-session`、事件）落在打开按钮上。整行带 `data-row-status`、`data-row-level`，箭头带 `data-row-crew`。

## 状态

底色的变化用 `--motion-base`，灯与操作淡入淡出（`--motion-fast`），箭头转向用 `--motion-move`；减少动效时直接换。

## 不支持

- 不排序、不写日期：`time` 由调用方写好。

## 隐藏通道理由

`state:inject`：翻译端口，由所在的面板或名单提供。
