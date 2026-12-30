---
标签: [state:inject]
别名: ["会话面板", "会话列表"]
---

# AgentSessionPanel

切换会话的面板：同一个组件放在点标题弹出的下拉里，和“会话”视图的“普通会话”一段里（`embedded`）。行为合同见 [`conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 2、3，行的样子见输出 82。

## 布局与交互

顶部一行是搜索凹槽（[`AgentListSearch`](AgentListSearch.md)，提示“搜索”，读屏名“搜索标题和说明”）与新建；过滤按钮在搜索框里的右端。过滤菜单最上面一组单选是作品范围（当前作品、全部作品；`scope` 为 null 时没有这一组），下面选 Profile、显示已归档。选了的条件是过滤按钮上的条数，“全部作品”也算一个；菜单里能一次清除（范围回到当前作品），有没有选都不改变高度。每行是一个 [`AgentSessionRow`](AgentSessionRow.md)：Profile 图标（名字在悬停提示）、标题、由谁托管（条目的 `host`）、时间与状态灯；说明在悬停提示里。等用户的亮起，不写字、不置顶。按最近活动从新到旧，不写日期标题，今天的与更早的之间空一点。改名、归档、恢复在每行悬停的菜单里，给了 `deletable`（整个面板）或条目自己带 `deletable` 时最后还有“删除…”：面板只发 `session.delete`，确认与删除归宿主。有没看过的回复的（`unread`）标题加重，右端的灯是强调色的点，读屏读“有没看过的回复”。每行打开会话的按钮带 `data-session="<会话 id>"`：宿主据此找到那一行，把改名之类的小浮层贴在它上面，浮层收起后焦点回到它。

子会话（条目带 `parentId`，且父会话也在条目里）挂在父会话下；父会话不在条目里的子会话不列出。父会话行首是折叠开关（箭头，悬停提示与读屏名“N 个子代理”，`data-panel-children`），是与打开会话的按钮并列的兄弟按钮（`aria-expanded`、`aria-controls`）；收起时有后代在等用户（`childWaiting`），父会话那一行亮起，读屏读“子代理等你处理”；展开后由在等的那一行自己亮。子会话都被筛掉、没有可展开的行时父会话照样亮（提醒按全部子会话算），这时没有开关。子会话由 [`AgentSessionChildRows`](AgentSessionChildRows.md) 画，每个一行，往里缩一层。只因后代命中筛选才列出的上级（`dimmed`）弱化显示，读屏说明它是上级。

展开有三种来源：用户手动展开或收起；选中会话的祖先、`expandFor` 里会话的祖先、有后代在等用户的父会话自动展开——自动只对新进入这个集合的会话生效一次（发一次 `update:expanded`），之后用户手动的优先；面板挂载时（关掉再打开）只补记录里没有的，用户收起过的不改回来。组元素的 id 带每个面板自己的前缀，下拉与左栏同时展开同一个父会话时不重复；收起时开关不带 `aria-controls`。展开记录受控（`expanded`），由宿主持有，面板关掉再打开还在；不给时面板自己记。

### 嵌在会话枢纽里

`embedded` 时不画搜索行，自己不滚，画成一段 [`AgentListSection`](AgentListSection.md)：标题“普通会话”与个数，右端是过滤与新建；`sectionOpen` 是展开着没有。`solo`（只看这一段）时不画段标题，过滤与新建送进 `toolsTarget`。搜索词由枢纽经 `query` 给。

## 数据

```ts
type SessionPanelFilter = {id: string; label: string; icon?: string; active: boolean};
type AgentSessionPanelProps = {
    items: readonly AgentSessionListItem[];
    selectedId: string | null;
    /** 时间列按它算，宿主要定期更新。 */
    now: number;
    query?: string;
    scope?: {value: "project" | "all"} | null;
    profiles?: readonly SessionPanelFilter[];
    showArchived?: boolean;
    loading?: boolean;
    error?: string | null;
    locale?: AgentLocale;
    /** 子会话的展开记录：true 展开、false 收起，没有的跟随自动规则。 */
    expanded?: Readonly<Record<string, boolean>>;
    /** 要露出的会话：它们的祖先自动展开一次。 */
    expandFor?: readonly string[];
    /** 嵌在会话枢纽里。 */
    embedded?: boolean;
    /** 嵌着、只看这一段。 */
    solo?: boolean;
    /** 只看这一段时过滤与新建送到哪里。 */
    toolsTarget?: HTMLElement | null;
    /** `v-model:sectionOpen`；不绑时自己记。 */
    sectionOpen?: boolean;
    /** 每一行的菜单里都有“删除…”；缺省只有自己带 `deletable` 的条目有。 */
    deletable?: boolean;
};
```

条目的 `unread?`、`deletable?` 见上。与嵌套有关的字段（`AgentSessionListItem`）：`parentId?`、`childCount?`（宿主按未过滤的会话算）、`childWaiting?`（同上）、`dimmed?`。

事件：`action`（`session.select`、`session.create`、`session.rename`、`session.archive`、`session.restore`、`session.delete`）、`update:query`、`update:scope`、`toggle-profile`、`update:show-archived`、`update:expanded`、`update:sectionOpen`。纯受控，筛选由宿主做。

## 隐藏通道理由

`state:inject`：翻译端口。放在视图之外时自己按 `locale` 建缺省端口，同 `AgentSessionList`。
