---
标签: [state:local, state:inject]
别名: ["消息视图", "Messages"]
---

# AgentMessages

“消息”视图的外框（docs/specs/agent/conversation.md 输出 57）：视图里只有聊天区，外加借给侧轨的视图段（`AgentMessagesSegment`）。没有宽窄两版、没有可拖的列表栏与抽屉：名单在视图段展开之后。

## 布局与交互

- 聊天区（默认插槽）占满视图；它一直是同一份 DOM，视图段换位置、收起展开都不重挂，滚动与输入框的焦点都在。
- 视图段在哪由宿主给的 `placement` 定：
  - `rail`：送进侧轨给的 `main`、`foot` 两个元素（工作台的右轨），展开时名单的顶行送进 `head`（侧轨顶行右端那一格）。视图里不占位置。`guest` 为真时视图段是常驻的、借给了别的容器（docs/specs/ui/workbench-layout.md 输出 50 的“常驻的视图段”），转给视图段不标当前。
  - `edge`：画在视图自己的右边缘，一栏宽 `width`，左边一条描边，这一栏写 `data-float-rail`；顶上让出 `--acv-segment-inset-top`（缺省 0，浮动窗把右上角留给“回到停靠”）。名单的顶行画在名单最上面。
    展开、收起时宿主把窗加宽或减宽同样的量、窗的宽度带过渡，过渡中聊天区按改之前的宽固定，视图段按新宽排在最终位置，由窗的边露出或盖住（docs/specs/ui/workbench-layout.md 输出 51 的“过渡”）。只改宽度（拖轨宽、键盘、双击回缺省）时宿主让窗与视图段同一次到位，外框不固定。
  - `rail` 与 `edge` 的 `width` 是此刻生效的宽，交给视图段按它排展开的名单；`tooNarrow` 转给视图段的展开收起按钮（“窗口太窄”）。
  - `none`：不显示（视图段这一刻没借到地方）。实例藏着、不卸载，换回 `rail` 或 `edge` 时状态、焦点与滚动都在（从浮动窗归位时中间有一刻是 `none`）。
  - `rail` 与 `edge` 之间换的是同一个视图段实例，只换去处：搜索词、焦点与滚动位置都在（搬完由视图段放回去）。
- 收着与展开、底段的按钮、“+N”、名单的搜索与加号、置顶菜单见 `AgentMessagesSegment` 与 `AgentMessagesList`；要不要展开由宿主向工作台请求，外框只转发事件。

## 数据

```ts
type AgentMessagesProps = {
    placement: MessagesSegmentPlacement; // {kind: "rail"; main; foot; head?; guest?; side?; width; tooNarrow?} | {kind: "edge"; width; tooNarrow?} | {kind: "none"}
    /** 视图段此刻生效的展开状态（工作台给）。 */
    expanded: boolean;
    sections: readonly MessagesContactSection[];
    /** 不归任何联系人的对话，画在展开的名单里（AgentMessagesList）；收着的一列不画。默认空。 */
    chats?: readonly MessagesLooseChat[];
    selected: {kind: "contact"; key: string} | {kind: "session"; id: string} | null;
    /** 聊天区开着的会话，交给名单（见 AgentMessagesList）。默认 null。 */
    selectedSession?: string | null;
    /** 搜索词（`v-model:botQuery`）：视图段收起时名单拿掉，搜索词留在宿主。 */
    botQuery?: string;
    /** 区域隐藏或拖到零：“当前”退成弱描边。默认 false。 */
    weak?: boolean;
    /** 名单上的加号（见 AgentMessagesList）；null 时没有加号。 */
    addBot?: MessagesAddBot | null;
    now: number;
    locale?: AgentLocale;
};

type AgentMessagesEmits = {
    (e: "update:botQuery", query: string): void;
    (e: "open-contact", key: string): void;
    /** 收着时点了“+N”：宿主请求展开，成功后调 `focusSearch`。 */
    (e: "show-list"): void;
    (e: "retry-contacts", sectionKey: string): void;
    /** 那几行的动作，见 AgentMessagesList。 */
    (e: "chat", action: AgentViewAction): void;
    /** 搜索框已空时按了 `Esc`：宿主把焦点交回聊天输入框。 */
    (e: "escape-search"): void;
    /** 视图段底段的展开、收起按钮：宿主向工作台请求。 */
    (e: "toggle-expanded"): void;
    (e: "add-bot-open", open: boolean): void;
    (e: "add-bot", presetId: string): void;
    /** 在名单行或收着的头像上的置顶菜单里选了“置顶”（`pinned` 为 true）或“取消置顶”：宿主调置顶，按新次序交回 `sections`，不先改本地；这次置顶有了结果时调 `settled`（成功的先交回新次序，见 AgentMessagesList）。 */
    (e: "pin-contact", key: string, pinned: boolean, settled: () => void): void;
    /** 名单里联系人下面那一层的动作（见 AgentMessagesList）。 */
    (e: "tree", key: string, action: MessagesTreeAction): void;
};

type AgentMessagesSlots = {
    /** 聊天区。 */
    default(): unknown;
};
```

`MessagesSegmentPlacement` 从 `@notnotype/nb-agent-ui/vue` 导出。expose `focusSearch()`（转给视图段）。attrs 透传到根元素；根上写 `data-messages-placement`。

## 状态

见 `AgentMessagesSegment` 与 `AgentMessagesList`。

## 不支持

- 不分版式：视图段的宽与展开由工作台定（docs/specs/ui/workbench-layout.md 输出 50）；外框只在展开、收起的过渡里量一次聊天区的宽，用来固定它。
- 不多开聊天区（t03 决定 7）。
- 不画会话面板：会话在单独的“会话”视图（docs/specs/agent/conversation.md 输出 82）。

## 隐藏通道理由

`state:inject`：翻译端口（经视图段与名单的 `provideAgentText`）。`state:local`：宿主不绑 `botQuery` 时的搜索词。
