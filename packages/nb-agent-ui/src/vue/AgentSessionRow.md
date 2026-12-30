---
标签: [state:inject]
别名: ["名单的一行", "Session row"]
---

# AgentSessionRow

名单里的一行：徽章、标题、时间，第二行是说明与状态。会话面板、会话列表、Bot 与旧外部对话的混排名单都用它，几处的徽章、标题与时间才在同一条纵轴上（[`conversation.md`](../../../../docs/specs/agent/conversation.md) 输出 82 的“行的样子”）。

## 布局与交互

- 从左到右：14px 的未读格、28px 的徽章格、正文。未读的点只画在自己那一格里，有没有点标题都不挪；`compact` 的徽章小一档，仍居中在同一格。
- 缺省两行、高 52px；`compact`（昨天及更早）一行、高 34px，不写第二行，状态的字挪到标题后面。
- 等用户的（`status` 是 `waiting`，或 `lit`：下面收着的在等）整行一层很淡的琥珀光，没有描边，不写字；读屏名在徽章的圈上。下面展开着、由那一行自己亮时给 `lit: false`，一次等待只亮一行。在跑、中断、出错在第二行写状态名；第二行的话已经说清在做什么时给 `stated`，不重复写。
- 当前的一行（`current`）是一片柔底，没有描边，`aria-current`。归档的（`archived`）徽章褪色并写“已归档”；只因下级命中才列出的（`dimmed`）弱化。
- 第二行右端的展开钮（`crew`）：几项、至多三枚小图标、一个箭头，平时没有底也没有框，悬停才浮出一点底，`aria-expanded`；与打开按钮并列，不嵌套。个数还没读到时给 null，只画箭头。
- `ops` 里的操作平时藏着，悬停、聚焦或菜单开着时出现在时间的位置上，时间让位；触屏上一直露着。

## 数据

```ts
type AgentSessionRowCrew = {
    count: number | null;
    open: boolean;
    label: string;
    icons?: readonly string[];
    controls?: string;
    waiting?: boolean;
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
    status?: AgentSessionListItem["status"];
    /** 不给时按 `status` 是不是 `waiting`。 */
    lit?: boolean;
    summary?: string;
    stated?: boolean;
    unread?: boolean;
    unreadLabel?: string;
    /** 未读几条；不写在行上，写在未读点的 `data-row-count` 上，读屏由 `unreadLabel` 说。 */
    count?: number;
    current?: boolean;
    archived?: boolean;
    dimmed?: boolean;
    compact?: boolean;
    crew?: AgentSessionRowCrew | null;
    strong?: boolean;
};
type AgentSessionRowEmits = {
    (e: "toggle-crew"): void;
    (e: "avatar-error", event: Event): void;
};
```

插槽：`mark`（标题后的小标记，例如图钉）、`note`（打开按钮里只给读屏的补充）、`ops`（悬停的操作）。`class`、`style` 落在整行上，其余 attrs（`data-session`、事件）落在打开按钮上。未读点带 `data-row-unread`，`count` 是正数时另带 `data-row-count`。

## 状态

底色与细边的变化用 `--motion-base`，未读点与操作淡入淡出（`--motion-fast`），箭头转向用 `--motion-move`；减少动效时直接换。

## 不支持

- 不排序、不决定哪天算“更早”：`compact` 由调用方给。

## 隐藏通道理由

`state:inject`：翻译端口，由所在的面板或名单提供。
