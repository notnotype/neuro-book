---
标签: [state:local, state:inject, env:portal, env:global]
别名: ["消息视图段", "Messages segment"]
---

# AgentMessagesSegment

“消息”视图借给侧轨的那一段（docs/specs/agent/conversation.md 输出 57，docs/specs/workbench/views.md 输出 21）：收着时是 48 像素宽的一组 bot 头像，展开时是名单（`AgentMessagesList`）。收着与展开是同一个组件，按 `expanded` 换画法，不看此刻的宽度（宽度过渡中也不换）。

内容分三处：`main`（中段，放不下时自己滚）、`foot`（底段，贴底不滚）与 `head`（展开时侧轨顶行右端那一格，名单的顶行送进去）。给了 `targets` 时各 `Teleport` 进宿主给的元素（工作台侧轨的位置）；不给时按顺序画在自己的位置上，宿主把它放在哪就在哪（浮动窗的右边缘、Lab），名单的顶行画在名单最上面。换位置是同一个实例，状态都在；DOM 是搬过去的，焦点与滚动位置由组件在搬完后放回去。

## 布局与交互

- **展开收起按钮**（`data-rail-toggle`、`data-messages-segment-toggle`，可访问名“展开”，`aria-expanded` 写状态，发 `toggle-expanded`）是视图段自己的（docs/specs/ui/workbench-layout.md 输出 50 的“三段”），右轨与浮动窗都是它：在底段，收着时是底段唯一的一项，展开时在名单靠窗口外缘的下角。两种是同一个元素，都带 `data-rail-item`（进侧轨的工具条），焦点跟着它走，不经 body。收着且 `tooNarrow` 时悬停与读屏描述给“窗口太窄”，按钮带 `data-rail-too-narrow`。
- **收着**（中段，从上到下）：
  - 一条短线（和上面的入口带分开）。
  - bot 一组：圆头像（没有头像或取不出来时写名字的第一个字；取不出来只算那一次，头像地址换了再取，换回取不出来过的地址也重新取）。当前 bot 的头像外有一圈强调色，`aria-current`；换当前 bot 时圈淡出淡入。未读是右上角的数字徽标；等你处理是 warning 色的圆点，和数字徽标形状不同（两者都有时只画圆点）。副聊天有新话（`othersUnread`）是右下角一个柔和的点（`data-strip-others-unread`），悬停提示与读屏名写“副聊天有新话”。
    放几个按中段量到的高度算（`src/messages-segment-fit.ts`，每格 40）：放不下时最后一个位置换成“+N”（`data-strip-more`），当前 bot 顶替最后一个头像；“+N”上画藏起来的那些的合计：有等你处理的写 warning 圆点（`data-strip-more-waiting`），不然有未读写未读合计（`data-strip-more-unread`）。点“+N”发 `show-list`，宿主请求展开，展开好了调 expose 的 `focusSearch()`。
    置顶的 bot（`pinnedAt` 不为空）头像上不画标记（位置不够），按钮写 `data-contact-pinned`，悬停提示写“<名字>，已置顶”，读屏名多“已置顶”（和未读、等你处理拼在一起）。
    头像上按右键、`ContextMenu` 键或 Shift+F10 出置顶菜单，同 `AgentMessagesList` 的行（一项“置顶”或“取消置顶”，选了发 `pin-contact`，不改本地次序；头像上置顶不滚动任何东西，交出的 `settled` 什么都不做）；菜单因选了菜单项、`Esc`、`Tab` 关掉时焦点回到这个头像，点到菜单外的不抢；展开时菜单关掉。菜单关掉时有 `ContextMenu` 自己的离场过渡（同 `AgentMessagesList`）。联系人的 `pinnable` 为 false 时头像上没有菜单，右键与按键不拦。
    `sections` 的次序变了（宿主重排）时，焦点在某个头像上的，重排之后仍在这个 bot 的头像上，不滚动；它被收进“+N”时落到“+N”上。头像直接换位，没有移动的过渡：放几个按高度截，又在展开收起的位移过渡里，离场的头像与两套位移会互相干扰。
  - `weak` 为真（区域隐藏或拖到零）时当前 bot 的圈换成弱的颜色（`--border-strong`，故意不显眼：读屏仍按 `aria-current`），根上写 `data-rail-weak`。
  - `guest` 为真（视图段是常驻的、借给了别的容器，docs/specs/ui/workbench-layout.md 输出 50 的“常驻的视图段”）时没有哪个头像是当前：不画圈、不写 `aria-current`。点头像照常发 `open-contact`，由宿主切回消息视图。
- **展开**：中段是 `AgentMessagesList`，宽由宿主给，顶行送进 `head`。名单在展开之后淡入，晚于宽度过渡（`--motion-layout`）开始，宽度长出来的过程中不挤着显示名字；减少动效时直接显示。收起时名单直接拿掉，搜索词经 `v-model:botQuery` 留在宿主。
- 收着时每个可聚焦项带 `data-rail-item`：侧轨把它们和入口排成一条，统一管 Tab 与方向键。不给 `targets` 时没有侧轨来管，每一项照常可 Tab。
- 换位置（侧轨与右边缘之间、侧轨换了元素）之后放回焦点与滚动位置：浏览器里被搬动的节点会丢焦点、滚动回到顶。平时就记（`focusin` 记最后获得焦点的一项，滚动在捕获阶段记每个滚过的元素），换位置时再取已经晚了：右轨的元素先被拆掉。用户自己把焦点挪出视图段时清掉记下的焦点；被拆掉、藏起来丢的不算，搬完即使工作台已把焦点交给了标签或外壳根也放回来。
- `side` 是侧轨在聊天区的哪一边：缺省 `end`（右轨），消息视图升格成主舞台时是 `start`（左轨）。它定三件事：悬停提示朝聊天区开（右轨向左、左轨向右；展开时底段按钮的提示在上面）、展开时名单与底段按钮贴着不动的那条外缘、按钮图标的朝向。
- 送进侧轨（给了 `targets`）且侧轨处于窄条皮肤态时，按钮（含“+N”）的颜色跟着工作台侧轨的皮肤变量（`--skin-activitybar-foreground`、`-hover`、`-active`、`-surface`）；宿主没给或画在自己的位置上（`targets` 为 null，如浮动窗右边缘与 Lab）时用 nb-ui 的正文与悬停色。

## 数据

```ts
type AgentMessagesSegmentProps = {
    expanded: boolean;
    /** 侧轨给的位置（`head` 只在展开时给）；不给（null）时画在自己的位置上。 */
    targets?: {main: HTMLElement; foot: HTMLElement; head?: HTMLElement | null} | null;
    sections: readonly MessagesContactSection[];
    /** 不归任何联系人的对话，画在展开的名单里（AgentMessagesList）；收着的一列不画。默认空。 */
    chats?: readonly MessagesLooseChat[];
    selected: {kind: "contact"; key: string} | {kind: "session"; id: string} | null;
    /** 聊天区开着的会话，交给名单（见 AgentMessagesList）。默认 null。 */
    selectedSession?: string | null;
    /** 搜索词（`v-model:botQuery`）；不绑时组件自己记。 */
    botQuery?: string;
    /** 区域隐藏或拖到零：“当前”退成弱描边。默认 false。 */
    weak?: boolean;
    /** 借给了别的容器的常驻视图段：不标当前。默认 false。 */
    guest?: boolean;
    /** 展开按钮给“窗口太窄”（宿主拒了展开请求、仍放不下）。默认 false。 */
    tooNarrow?: boolean;
    /** 名单上的加号（见 AgentMessagesList）。 */
    addBot?: MessagesAddBot | null;
    now: number;
    locale?: AgentLocale;
    /** 侧轨在聊天区的哪一边。默认 "end"。 */
    side?: "start" | "end";
};

type AgentMessagesSegmentEmits = {
    (e: "update:botQuery", query: string): void;
    (e: "open-contact", key: string): void;
    /** 收着时点了“+N”：宿主请求展开。 */
    (e: "show-list"): void;
    (e: "retry-contacts", sectionKey: string): void;
    /** 那几行的动作，见 AgentMessagesList。 */
    (e: "chat", action: AgentViewAction): void;
    /** 搜索框已空时按了 `Esc`。 */
    (e: "escape-search"): void;
    /** 点了展开收起按钮：宿主向工作台请求。 */
    (e: "toggle-expanded"): void;
    (e: "add-bot-open", open: boolean): void;
    (e: "add-bot", presetId: string): void;
    /** 在头像或名单行的置顶菜单里选了“置顶”（`pinned` 为 true）或“取消置顶”；宿主有了结果时调 `settled`（见 AgentMessagesList）。 */
    (e: "pin-contact", key: string, pinned: boolean, settled: () => void): void;
    /** 名单里联系人下面那一层的动作（见 AgentMessagesList）。 */
    (e: "tree", key: string, action: MessagesTreeAction): void;
};
```

expose `focusSearch()`：展开着、名单已挂上时交给名单的 `focusSearch`；名单还没挂上时记下，挂上后再给，挂上之前又收起就作废。宿主只在展开请求成功（`done`）之后调它。根上写 `data-messages-segment` 与 `data-messages-segment-state`（`collapsed`、`expanded`）；`targets` 给了时这两个属性在 `main` 里那一份上。

## 状态

名单的加载中、失败、空、没有命中见 `AgentMessagesList`。收着时：联系人还在加载或读不到时 bot 一组是空的，短线照画。

## 不支持

- 不自己请求展开：展开要过工作台的预算，由宿主经视图段的 `request` 去要。
- 不画容器入口：那是侧轨自己的。
- 收着时不画新对话与会话：会话在“会话”视图（docs/specs/agent/conversation.md 输出 82）。

## 隐藏通道理由

`state:inject`：翻译端口（`provideAgentText`）。`state:local`：中段量到的高度（按它截）；等名单挂上再给焦点；取不出来的头像（联系人 key 对失败的那个地址，联系人的地址换了就拿掉）；置顶菜单开在哪个头像上。`env:portal`：置顶菜单（nb-ui `ContextMenu`）渲染到 `body`。`env:global`：菜单挂着时在 `document` 上监听外部点击与按键（`ContextMenu` 自己的，卸载时解除）。
