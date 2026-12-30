---
标签: [state:local, state:inject, env:portal, env:global]
别名: ["消息列表", "Messages list"]
---

# AgentMessagesList

“消息”视图的名单（docs/specs/agent/conversation.md 输出 1–3、57，docs/specs/bots/view.md 输出 2、10）：IM 式的联系人列表，一个 bot 一行，顶上一行是搜索与加号。它是消息视图段展开时的内容（`AgentMessagesSegment`）；视图段收起时名单拿掉，搜索词经 `v-model:botQuery` 留在宿主。“会话”视图的“Bot 对话”一段也是它（`embedded`，不给 `chats`；docs/specs/agent/conversation.md 输出 82）。

## 布局与交互

- 顶部一行（`data-messages-head`），没有分组标题：
  - 搜索凹槽（`data-messages-search`，[`AgentListSearch`](../AgentListSearch.md)）：提示“搜索 Bot 或聊天”，按 Bot 名字与聊天标题筛选（大小写不分；Bot 名字未命中但子聊天命中时自动展开显示命中项）。有字时右端显示清空按钮（`data-messages-search-close`）。框里 `Esc`：有字先清空；已空时发 `escape-search`，宿主把焦点交回聊天输入框。
  - 右端是加号（`data-messages-add-bot`，宿主给了 `addBot` 才有），点了出浮层（nb-ui `Popover`，贴着按钮右对齐），内容是 `AgentAddBot`；开合经 `add-bot-open` 交宿主，`addBot.open` 受控。
- 一行一个联系人，这一行就是它的主聊天：
  - 画成 [`AgentSessionRow`](../AgentSessionRow.md)：20px 圆角方头像（没有头像或取不出来时写名字的第一个字；取不出来只算那一次，头像地址换了再取）、名字、主聊天由谁托管（`host`）、时间（`last.at`）与状态灯；
  - `status`，没有时是最后一句话（`last.text`），写在名字的悬停提示里，行上不写。写什么由宿主按 docs/specs/bots/view.md 输出 2 的次序定；
  - 收着时名下任何一场在等用户、在跑都由这一行亮；展开着、看得到在等的那一行时只有那一行亮；
  - 有新话时名字加重、灯是未读点（`data-row-unread`），行上不写数字：主聊天的未读数在读屏名与 `data-row-count` 上（正整数才写）；只有副聊天有新话（`othersUnread`）时没有数；
  - 选中的行是一片柔底，`aria-current`；
  - 置顶的行（`pinnedAt` 不为空）在名字后面画一个淡色的小图钉，行上写 `data-contact-pinned`；图钉出现与消失淡入淡出（`opacity`，`--motion-fast`）。行的读屏文字多一段只给读屏的“已置顶”，不写 `aria-label`：行的读屏名由名字、托管、时间、状态拼成，写了会把它们盖掉；
  - 行尾的操作（悬停、聚焦或菜单开着时在时间与灯的位置上露出，触屏上一直露着；键盘 Tab 可达）：支持树时有 `+`（`data-messages-contact-new-chat`、`data-chat-new`，提示“新建聊天”，`creating` 时转圈禁点），然后是“更多”（`data-messages-contact-more`）。
- 联系人带 `tree` 时行首是展开箭头（`data-messages-tree-toggle`，`aria-expanded`），点了发 `tree`（`tree.toggle`）；展开着时行下面是 `AgentChatTree`，开着的是名下的副聊天时当前的底色标在那一场上，开着主聊天时标在这一行。点联系人的行照旧发 `open-contact`，不展开。搜索中也能展开。
- 置顶菜单（docs/specs/agent/conversation.md 输出 53 的“置顶入口”）：在行上按右键、`ContextMenu` 键或 Shift+F10，或点“更多”，出 nb-ui 的 `ContextMenu`，只有一项：没置顶时是“置顶”，置顶了是“取消置顶”（按菜单开着时联系人的 `pinnedAt` 写）。选了发 `pin-contact`（联系人 key、目标值与 `settled`），不改本地的次序：宿主调置顶，按新次序交回 `sections`，这次置顶有了结果（成功、失败、没有变化）时调 `settled`，成功的在调之前已交回新次序。搜索中的行同样有。菜单开着时这个联系人从 `sections` 里没了，菜单关掉。键盘打开时菜单在行的左下，“更多”打开时在按钮下面，右键在指针处。联系人的 `pinnable` 为 false（宿主的贡献方不支持置顶）时这一行没有菜单：不画“更多”，时间不让位，右键与按键不拦。
- 焦点：菜单因选了菜单项、`Esc` 或 `Tab` 关掉时，焦点回到打开它的那一行或那个“更多”按钮；点到菜单外关掉的，焦点已随用户走，不抢。`sections` 的次序变了（宿主重排）时，焦点在某一行或它的“更多”上的，重排之后仍在这个联系人的同一个元素上，不滚动（浏览器里被搬动的节点会丢焦点）。
- 用户经菜单置顶或取消置顶的那一行：等 `sections` 里它的置顶状态变成选的那样（宿主重排之后），把它滚进列表区的视野（贴最近的一边，只滚列表区）；收到消息引起的重排不滚动。只等这一次置顶的结果：宿主调 `settled` 之后的这一轮刷新里还没变成选的那样（失败、没有变化），就不再等，之后别的窗口或侧轨头像让这一行换位都不滚。
- 行换位置时有移动的过渡（`transform`，`--motion-move` 配 `--ease-layout`），只在行的集合没变、不在搜索、不是第一次有最后一句话（之前每个联系人的 `last` 都是 null）时有；其余直接换位。行只是换位置，出现与消失不做过渡。
- 联系人按 `sections` 分段（每个贡献方一段，段之间不画标题）：加载中写“正在加载…”；失败写原因与“重试”（发 `retry-contacts`）；所有段都读到了、一个联系人都没有时写“还没有 bot”。搜索没有命中写“没有匹配的 bot”。
- `chats` 里是不归任何联系人的对话，每场一行（[`AgentMessagesChatRow`](AgentMessagesChatRow.md)）：排在第一段里，按 `at` 与没置顶的联系人的 `last.at` 比先后，置顶的联系人始终在前；没有单独的一组。搜索按标题筛。点行与行菜单都发 `chat`。
- 名单自己不定宽，宽由外框给；行内文字单行省略号截断。

### 嵌在会话枢纽里

`embedded` 时不画搜索行，自己不滚，画成一段 [`AgentListSection`](../AgentListSection.md)：标题“Bot 对话”与个数（搜索时是命中的个数），右端是加号；`sectionOpen` 是展开着没有。搜索词由枢纽经 `botQuery` 给。`focus` 是只看这一位：只画它一行，树一直展开、没有箭头，不画段标题，新聊天的按钮（`data-focus-new-chat`）送进 `toolsTarget`。

## 数据

```ts
type AgentMessagesListProps = {
    /** 联系人，按贡献方分段。 */
    sections: readonly MessagesContactSection[];
    /** 不归任何联系人的对话，与联系人混排。默认空。 */
    chats?: readonly MessagesLooseChat[];
    /** 选中的联系人的 `key`；没有为 null。 */
    selectedContact: string | null;
    /** 聊天区开着的会话：展开着的联系人标它下面的那一场。默认 null。 */
    selectedSession?: string | null;
    /** 时间列按它算，宿主定期更新。 */
    now: number;
    locale?: AgentLocale;
    /** 搜索词（`v-model:botQuery`）；不绑时组件自己记。 */
    botQuery?: string;
    /** 顶行送去的元素（侧轨展开时顶行右端那一格）；null 时画在名单最上面。 */
    headTarget?: HTMLElement | null;
    /** “添一位 Bot”的浮层状态（`AgentAddBot`）；null 时没有加号。 */
    addBot?: MessagesAddBot | null;
    /** 要标出来的一件派出去的活（AgentChatTree）；它的联系人与聊天由宿主展开。默认 null。 */
    highlightWork?: {readonly sessionId: string; readonly workId: string} | null;
    /** 嵌在会话枢纽里。默认 false。 */
    embedded?: boolean;
    /** 嵌着时只看这一位（联系人的 `key`）。默认 null。 */
    focus?: string | null;
    /** 只看一位时新聊天的按钮送到哪里。默认 null。 */
    toolsTarget?: HTMLElement | null;
    /** `v-model:sectionOpen`；不绑时自己记。 */
    sectionOpen?: boolean;
};

type AgentMessagesListEmits = {
    /** 点了联系人。 */
    (e: "open-contact", key: string): void;
    /** 点了某一段的“重试”。 */
    (e: "retry-contacts", sectionKey: string): void;
    (e: "update:botQuery", query: string): void;
    (e: "update:sectionOpen", open: boolean): void;
    /** 搜索框已空时按了 `Esc`。 */
    (e: "escape-search"): void;
    /** 加号的浮层要开（true）或关；浮层里的“重试”也发 true。 */
    (e: "add-bot-open", open: boolean): void;
    /** 在浮层里点了一个预设。 */
    (e: "add-bot", presetId: string): void;
    /** 在置顶菜单里选了“置顶”（`pinned` 为 true）或“取消置顶”；宿主在这次置顶有了结果时调 `settled`（成功的先交回新次序）。 */
    (e: "pin-contact", key: string, pinned: boolean, settled: () => void): void;
    /** 联系人下面那一层的动作（AgentChatTree），`key` 是哪个联系人。 */
    (e: "tree", key: string, action: MessagesTreeAction): void;
    /** 不归任何联系人的那几行：`session.select`、`session.rename`、`session.archive`、`session.delete`；改名与删除的确认归宿主。 */
    (e: "chat", action: AgentViewAction): void;
};
```

类型 `MessagesContactSection`、`MessagesContact`、`MessagesLooseChat`、`MessagesAddBot` 见 `src/types.ts`。expose `focusSearch()`：直接聚焦并选中搜索框。attrs 透传到根元素。

## 状态

见上面“布局与交互”的加载中、失败、空、没有命中。

过渡（减少动效时行都直接换位）：图钉出现与消失淡入淡出（`--motion-fast`）；行换位置走移动的过渡（`--motion-move`、`--ease-layout`），行的集合变了、在搜索、第一次有最后一句话时直接换位（新出现与消失的行和别的行一起动会让人看不出谁是新的；启动时数完未读的那一次是一次整理，不是“谁收到了消息”）；行尾操作组（新开聊天与“更多”）露出与藏起淡入淡出（`opacity`，`--motion-fast`），时间同时让位；置顶菜单出现与消失用 nb-ui `ContextMenu` 自己的进出过渡（组件一直挂着、只切 `open`，离场过渡中菜单项不跟着置顶的结果换字）。减少动效时令牌为 0，都直接换。

## 不支持

- 不排序：联系人按宿主给的顺序（置顶在前、其余按最近消息的显示次序由宿主排好，docs/specs/agent/conversation.md 输出 53）；`pinnedAt` 在这里只看有没有，不比大小。
- 不画普通会话：除了宿主经 `chats` 给的那几场，都在“会话”视图的“普通会话”一段（docs/specs/agent/conversation.md 输出 82）。
- 不自己算悬停提示里的那一句：等你点头、在做写什么由宿主给 `status`。

## 隐藏通道理由

`state:inject`：翻译端口（`provideAgentText`），同包里的其它组件。`state:local`：宿主不绑 `botQuery` 时的搜索词；置顶菜单开在哪一行、从哪个元素打开、离场过渡中画的项；等着滚进视野的那一行。`env:portal`：置顶菜单（nb-ui `ContextMenu`）渲染到 `body`；加号的浮层（nb-ui `Popover`）渲染到 `body`。`env:global`：列表挂着时在 `document` 上监听外部点击与按键（`ContextMenu` 一直挂着，它自己的监听，菜单关着时不动作，卸载时解除）。
