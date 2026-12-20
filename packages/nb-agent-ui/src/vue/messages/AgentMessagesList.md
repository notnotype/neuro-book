---
标签: [state:local, state:inject, env:portal, env:global]
别名: ["消息列表", "Messages list"]
---

# AgentMessagesList

“消息”视图的列表（docs/specs/agent/conversation.md 输出 1–3、docs/specs/bots/view.md）：底部是“Bot”“会话”两项的导航，bot 一页是 IM 式的联系人列表，会话一页由宿主经插槽放会话面板（`AgentSessionPanel`）。它是消息视图段展开时的完整列表（`AgentMessagesSegment`）；视图段收起时列表拿掉，bot 页的搜索词经 `v-model:botQuery` 留在宿主，会话页的搜索词本来在宿主。

## 布局与交互

- 底部导航（`data-messages-nav`，高 52 像素，上面一条细线）：“Bot”与“会话”两项等分，图标在上、字在下（图标同视图段收着时底段的两项），当前页用强调色与粗一档的字重，另一页用淡色，焦点是项里面的内嵌焦点线（两项填满导航，外扩光晕会被裁）（docs/specs/agent/conversation.md 输出 57 的“展开”）。Bot 一项的角标是所有联系人未读的合计（`data-messages-summary`，中性色的小胶囊，没有不写）；有等你处理时 warning 色、方角（`data-messages-summary-waiting`），没有未读只有等你处理时是一个 warning 圆点；读屏名带上未读或“等你处理”。这是一组 `tablist`：当前页是 Tab 停靠点，左右方向键、`Home`、`End` 换页并把焦点带过去；项带 `aria-selected` 与面板的 `aria-controls`，面板带 `aria-labelledby`。点了只换这一页，不换聊天区；宿主打开会话时按会话有没有归属切页。换页时新的一页淡入（减少动效时直接换）。
- 搜索行右端按 `--acv-list-inset-end`（缺省 0）让位：视图段把展开收起按钮画在列表区右上角。
- bot 一页：顶上一个搜索框（放大镜图标，提示“搜索”），按名字筛（大小写不分）；下面一行一个联系人：
  - 头像（没有头像或取不出来时写名字的第一个字；取不出来只算那一次，头像地址换了再取，换回取不出来过的地址也重新取）、名字、时间（`last.at`，同会话列表的时间列）；
  - 第二行：在跑时蓝字“正在回复…”，等你时黄字“等你处理”，平时是最后一句话（`last.text`），没有写淡色的“还没有消息”；
  - 右边是未读数（正整数才写）；
  - 选中的行底色同会话面板的当前行，`aria-current`；
  - 置顶的行（`pinnedAt` 不为空）在时间前面画一个淡色的小图钉，行上写 `data-contact-pinned`；图钉出现与消失淡入淡出（`opacity`，`--motion-fast`）。行的读屏文字多一段只给读屏的“已置顶”，不写 `aria-label`：行的读屏名由名字、时间、最后一句话、未读拼成，写了会把它们盖掉；
  - 悬停或聚焦在这一行（`:focus-within`）时，时间的位置露出“更多”按钮（`data-messages-contact-more`，同会话面板的行，按钮与行是并列的兄弟），菜单开着时也露着；藏着时不接指针，点在那里的是这一行。没有悬停的设备（`@media (hover: none)`，触屏）上“更多”一直露着，能置顶的行的时间与图钉一直让位。
- 置顶菜单（docs/specs/agent/conversation.md 输出 53 的“置顶入口”）：在行上按右键、`ContextMenu` 键或 Shift+F10，或点“更多”，出 nb-ui 的 `ContextMenu`，只有一项：没置顶时是“置顶”，置顶了是“取消置顶”（按菜单开着时联系人的 `pinnedAt` 写）。选了发 `pin-contact`（联系人 key、目标值与 `settled`），不改本地的次序：宿主调置顶，按新次序交回 `sections`，这次置顶有了结果（成功、失败、没有变化）时调 `settled`，成功的在调之前已交回新次序。搜索中的行同样有。菜单开着时这个联系人从 `sections` 里没了，菜单关掉。键盘打开时菜单在行的左下，“更多”打开时在按钮下面，右键在指针处。联系人的 `pinnable` 为 false（宿主的贡献方不支持置顶）时这一行没有菜单：不画“更多”，时间不让位，右键与按键不拦。
- 焦点：菜单因选了菜单项、`Esc` 或 `Tab` 关掉时，焦点回到打开它的那一行或那个“更多”按钮；点到菜单外关掉的，焦点已随用户走，不抢。`sections` 的次序变了（宿主重排）时，焦点在某一行或它的“更多”上的，重排之后仍在这个联系人的同一个元素上，不滚动（浏览器里被搬动的节点会丢焦点）。
- 用户经菜单置顶或取消置顶的那一行：等 `sections` 里它的置顶状态变成选的那样（宿主重排之后），把它滚进列表区的视野（贴最近的一边，只滚列表区）；收到消息引起的重排不滚动。只等这一次置顶的结果：宿主调 `settled` 之后的这一轮刷新里还没变成选的那样（失败、没有变化），就不再等，之后别的窗口或侧轨头像让这一行换位都不滚。
- 行换位置时有移动的过渡（`transform`，`--motion-move` 配 `--ease-layout`），只在行的集合没变、不在搜索、不是第一次有最后一句话（之前每个联系人的 `last` 都是 null）时有；其余直接换位。行只是换位置，出现与消失不做过渡。
- 联系人按 `sections` 分段（每个贡献方一段，段之间不画标题）：加载中写“正在加载…”；失败写原因与“重试”（发 `retry-contacts`）；所有段都读到了、一个联系人都没有时写“还没有 bot”。搜索没有命中写“没有匹配的 bot”。
- 会话一页：插槽 `sessions` 的内容占满剩下的高度，自己滚。
- 搜索框里 `Esc`（两页一样）：框里有字先清空（会话页在框上发一次 `input`，走会话面板自己的 `v-model`）；已空时发 `escape-search`，由宿主把焦点交回聊天输入框。
- 列表自己不定宽，宽由外框给（视图段展开的宽度）；行内文字单行省略号截断，时间与未读数固定在右边。

## 数据

```ts
type AgentMessagesListProps = {
    /** 当前页（受控，`v-model:tab`）。 */
    tab: "bot" | "sessions";
    /** 联系人，按贡献方分段。 */
    sections: readonly MessagesContactSection[];
    /** 选中的联系人的 `key`；没有为 null。 */
    selectedContact: string | null;
    /** 时间列按它算，宿主定期更新。 */
    now: number;
    locale?: AgentLocale;
    /** bot 页的搜索词（`v-model:botQuery`）；不绑时组件自己记。 */
    botQuery?: string;
    /** 仅展示 bot 联系人页：隐藏底部“Bot / 会话”导航与会话页（Agent 景主舞台用）。默认 false。 */
    botsOnly?: boolean;
};

type AgentMessagesListEmits = {
    (e: "update:tab", tab: "bot" | "sessions"): void;
    /** 点了联系人。 */
    (e: "open-contact", key: string): void;
    /** 点了某一段的“重试”。 */
    (e: "retry-contacts", sectionKey: string): void;
    (e: "update:botQuery", query: string): void;
    /** 搜索框已空时按了 `Esc`。 */
    (e: "escape-search"): void;
    /** 在置顶菜单里选了“置顶”（`pinned` 为 true）或“取消置顶”；宿主在这次置顶有了结果时调 `settled`（成功的先交回新次序）。 */
    (e: "pin-contact", key: string, pinned: boolean, settled: () => void): void;
};

type AgentMessagesListSlots = {
    /** 会话一页的内容（会话面板）。 */
    sessions(): unknown;
};
```

类型 `MessagesContactSection`、`MessagesContact` 见 `src/types.ts`。expose `focusSearch(page)`：把焦点给这一页的搜索框（会话页是插槽里的第一个输入框）。attrs 透传到根元素。

## 状态

见上面“布局与交互”的加载中、失败、空、没有命中。

过渡（减少动效时行都直接换位）：图钉出现与消失淡入淡出（`--motion-fast`）；行换位置走移动的过渡（`--motion-move`、`--ease-layout`），行的集合变了、在搜索、第一次有最后一句话时直接换位（新出现与消失的行和别的行一起动会让人看不出谁是新的；启动时数完未读的那一次是一次整理，不是“谁收到了消息”）；“更多”按钮露出与藏起淡入淡出（`opacity`，`--motion-fast`），时间同时让位；置顶菜单出现与消失用 nb-ui `ContextMenu` 自己的进出过渡（组件一直挂着、只切 `open`，离场过渡中菜单项不跟着置顶的结果换字）。减少动效时令牌为 0，都直接换。

## 不支持

- 不排序：联系人按宿主给的顺序（置顶在前、其余按最近消息的显示次序由宿主排好，docs/specs/agent/conversation.md 输出 53）；`pinnedAt` 在这里只看有没有，不比大小。
- 不画子会话与子 bot（t03 决定 13：进聊天头部的子代理入口）。
- 第二行不写具体在做什么（t15 决定 6）。

## 隐藏通道理由

`state:inject`：翻译端口（`provideAgentText`），同包里的其它组件。`state:local`：宿主不绑 `botQuery` 时的搜索词；置顶菜单开在哪一行、从哪个元素打开、离场过渡中画的项；等着滚进视野的那一行。`env:portal`：置顶菜单（nb-ui `ContextMenu`）渲染到 `body`。`env:global`：列表挂着时在 `document` 上监听外部点击与按键（`ContextMenu` 一直挂着，它自己的监听，菜单关着时不动作，卸载时解除）。
