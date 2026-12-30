---
标签: [state:local, state:inject, env:portal]
别名: ["会话枢纽", "Session hub"]
---

# AgentSessionHub

“会话”视图的外框（[`conversation.md`](../../../../docs/specs/agent/conversation.md) 输出 82）：左边一个滚动区放 Bot 与普通会话两份名单，最右缘一条 44px 的窄轨换看哪些。名单由宿主经插槽给，通常是嵌着的 [`AgentMessagesList`](messages/AgentMessagesList.md) 与 [`AgentSessionPanel`](AgentSessionPanel.md)。窄轨画在这个视图自己的内容里，停在同一处的别的视图没有它。

## 布局与交互

- **窄轨**（`data-hub-rail`，竖排的 `tablist`）：从上到下是“全部会话”“普通会话”和每位 Bot 的头像，一格一个（`data-hub-stop="all|plain|bot:<key>"`）。选中的一格由一片纸色托着，和左边的名单连成一张纸，换格时滑过去。上下键、`Home`、`End` 换格并跟着选中。Bot 多得放不下时窄轨自己滚。
- 格子右上角的点（`data-hub-state`）：有在等用户的是暖光，否则有没看过的是强调色；悬停提示与读屏名是名字加状态。“全部会话”不带点。
- 窄轨底部的加号（`data-hub-create`）开菜单：看着一位有名下聊天的 Bot 时头一项是和它开新聊天，然后是新会话；`canAddBot` 时有“添一位 Bot”。
- **标题与操作**：标题（`data-hub-title`）写正在看哪些。右端是放大镜（`data-hub-search-open`），点开后搜索框（`data-hub-search`）从右往左铺满这一行并聚焦，两份名单共用一个词。`Esc` 先清词，再按收起，焦点回到放大镜；没写字就走开也收起。
- 给了 `head` 时标题与操作送进那两个元素，不另占一行；没给时自己在顶上画一行。
- 正看着的 Bot 从 `contacts` 里没了时回到全部；`contacts` 是空的不算，名单可能还没读到。

## 数据

```ts
type AgentSessionHubProps = {
    contacts: readonly MessagesContact[];
    /** 普通会话里有没有在等用户的、没看过的。 */
    plain: {waiting: boolean; unread: boolean};
    head?: {title: HTMLElement; end: HTMLElement} | null;
    canAddBot?: boolean;
    locale?: AgentLocale;
    /** `v-model:scope`、`v-model:query`；不绑时自己记。 */
    scope?: AgentHubScope;
    query?: string;
};
type AgentSessionHubEmits = {
    (e: "new-session"): void;
    (e: "new-chat", key: string): void;
    (e: "add-bot"): void;
    (e: "update:scope", scope: AgentHubScope): void;
    (e: "update:query", query: string): void;
};
type AgentSessionHubSlots = {
    /** `tools` 是只看一样时放那份名单操作的元素，交给名单的 `toolsTarget`。 */
    default?(slot: {scope: AgentHubScope; tools: HTMLElement | null}): unknown;
};
```

expose `openSearch()`：打开搜索框并聚焦。

## 状态

换看哪些时名单淡入并从窄轨一侧移进几像素（`--motion-base`），滚动区回到顶上；外框尺寸不变。减少动效时都直接到位。

## 不支持

- 不筛选、不排序：词与范围交给插槽里的名单。
- 不记住看的是哪一位、哪一段收着：宿主绑 `v-model` 自己存。

## 隐藏通道理由

`state:local`：搜索框开着没有；不绑 `v-model` 时的范围与词；取不出来的头像。`state:inject`：翻译端口（`provideAgentText`）。`env:portal`：加号的菜单与悬停提示渲染到 `body`；标题与操作送进 `head`。
