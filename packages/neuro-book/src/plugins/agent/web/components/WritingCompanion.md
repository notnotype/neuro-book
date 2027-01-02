---
标签: [state:local, state:inject, persist:local, env:global]
别名: ["写作搭子", "AI 搭子", "Writing Companion", "星璃悬浮球"]
---

# WritingCompanion

场景模式里写作景的 AI 搭子：角落里的轻浮层，聊天、bot 切换与收起时的呼吸胶囊都在这里。由 `nbook.agent` 贡献到工作台的 `workbench.companions`（`nbook.agent.companion`），工作台只给三态与位置并负责保存、停靠时让主画布让位、标题栏的开合入口；外壳是 nb-ui 的 [`FloatingShell`](../../../../../../nb-ui/src/components/feedback/FloatingShell.md)，三态之间的位移与缩放归它。

它是 `view` 位置对话的第三种画法（另两种：停靠的消息视图 `MessagesHost.vue`、编辑区页面）：宿主、联系人打开流程与消息状态（`messages-model.ts`）和消息视图是同一份。`focus-session`、引用到对话、状态栏的“打开消息视图”都经 `OPEN_VIEW_COMMAND` 选 `view` 位置的会话，搭子若另用宿主，这些流程会把会话开在看不见的对话里。写作景里右栏是隐藏的，所以不会与停靠的消息视图同时可见；`reveal` 在写作景里由工作台处理成展开搭子。搭子是按 bot 聊天的入口：不画会话列表与最近会话，不画“新对话”。

## 布局

- 根是 `FloatingShell`：`float` 缺省宽 400px、高 `min(640px, calc(100vh - 96px))`，缩放过的用记下的大小，小视口不溢出（外壳按视口宽减去两侧边距收窄，高不超过标题栏以下减两侧边距）；`dock` 宽 380px、贴右缘。外观是 `.nb-surface-glass-elevated`，读屏名是当前 bot 的名字。
- **单层合并头**（`#header`，`float` 时空白处可拖，按钮与切换控件不起拖）：搭子把对话的 `ViewHead` 槽位收进这一行，不再在正文里叠出第二层头，也不重复画当前 bot 的头像与名字。从左到右依次是：子会话返回槽位（平时为空隐藏）、bot 头像 chip 切换条、非 bot 会话时的标题兜底槽位（选中 bot 时隐藏）、“聊天 | 委托单”切换（经 `afterTitle` 槽位送入，省略分隔竖线）、右侧操作组（经 `end` 槽位送入的更多菜单“⋯”及停靠/收起按钮）。
  - chip 是消息视图 bot 页的联系人（同一个显示次序：置顶、最近有话的在前）：26px 圆；联系人有 `avatar` 用图，读不出来或没有时取名字首字、底色 `--accent-main` 混透明。宿主此刻开着的联系人的 chip 带底色并向右展开显示名字（最宽 `6.5rem`，超出截断），其余只有头像。bot 多到放不下时这一排横向滚动（不画滚动条），选中的 chip 换人时滚进可见范围，不撑宽浮窗。
  - 未读：头像右上角的小圆点，计数用 `tabular-nums`（超过 99 写 99+）；等你处理（含子代理在等）换警示色的“!”。徽标只画在头像上，名字后不重复。
  - 右端按钮：对话的更多菜单“⋯”、停靠或浮动（`float` 时是“停靠到右侧”，`dock` 时是“浮动显示”）与“收起”，都是 `IconButton`，带 `title` 与 `aria-label`。盖层覆盖或空态时隐藏对话槽位（返回、聊天/委托单、更多菜单），保留 chip、停靠与收起。
- **字号**：对话区里的消息与输入框比右栏小一档（主题的 `--text-sm`、`--text-md` 各减 1px，`nbook` 主题下 14px 变 13px），行高按倍数跟着缩；更小的字与单层合并头不变。
- **正文**：`view` 位置的对话（`ConversationHost`，接收搭子提供的 `head`，不带会话列表与“新建”），铺满头以下的高度，背景透明（透出外壳的毛玻璃）。对话头已并入上方的单层合并头，正文顶上不画第二层头，也不画“关闭”（搭子头里已有“收起”，传 `escape` 不传 `close`，输入框里的 Esc 同样收起）。盖层 `ContactCover` 盖在对话上，逻辑同 `MessagesHost`：还没有模型又没有打开的会话时的第一屏（“接上模型”打开的面板也画在盖层里）、点联系人到聊天出现之间（没有模型、正在打开、打不开）、联系人不能用、没有打开任何会话停在 bot 页时的“选一个 bot”（它的按钮把焦点交给头里的 bot 切换条，搭子里没有 bot 列表页）；盖着时下面的对话 `inert` 并淡出隐藏，外壳的毛玻璃保持通透。
- **收起态（悬浮球 Floating Orb）**（`#collapsed` 插槽）：一颗可自由拖拽的圆润毛玻璃悬浮球（`.nb-surface-glass-elevated`，自带 `--shadow-float`），默认停在编辑区/舞台右下角（离边 18px），里面是代表的 bot（选中的，没有时第一个）的头像和徽标：任何 bot 在等你处理是警示色“!”，否则是各 bot 未读之和；外圈一层缓慢的呼吸光晕（`--accent-main` 混透明）。这个插槽同时是未来 `nb-pet` 插件的挂载点：精灵接管这个角落时替换胶囊，不改外壳。
- **空态**：没有联系人、也没有打开的会话，而且联系人读不到时，正文写原因（`conversation.messages.contactsFailed`）与“重试”（`provider.reload`）。有模型又没有 bot 时对话照常画（可以直接新开会话）；没有模型由盖层的第一屏处理。收起态在没有联系人时不画胶囊。

## 交互

- 点 chip：`model.openContact(key)`（与消息视图同一个联系人打开流程），换到这个 bot 的主对话，再走揭示通道（`reveal`）并把焦点放进输入框。选中态不是组件自己记的，读宿主此刻开着的联系人：别处选会话（`focus-session`、命令）后 chip 的选中跟着变。`tablist` 语义：选中的 chip `aria-selected="true"`，roving tabindex（没有选中的时第一个可 Tab），左右方向键与 Home、End 在 chip 之间移焦点，Enter 或空格切换。
- **看到**：展开（`float`、`dock`）且窗口有焦点、没有盖层时，把已应用的 seq 交给归属插件（`model.watchSeen`）；收起时不算看到。
- 正文里画对话的组件缺省是真的 `ConversationHost`，`conversationView` 可换成占位（Lab 与组件测试用）。
- **缩放**（只有 `float`）：四边四角拖动（nb-layout 的 `FloatWindowHandles`），最小 300×320，跟手的边不越过窗口（左右与底留 12px、顶上再让出标题栏）。拖动中只写外壳元素的样式，松手才发 `update:size`，整份对话不随每一帧重画；Esc 取消。还停在默认右下角、右边与下边没动时不发 `update:position`，正文照常按实际宽度让位。键盘：能聚焦的缩放手柄在左上角（贴着右下角时往左、往上才有地方放大），方向键 10px、Shift 1px；另有只在聚焦时露出的移动把手。
- 对话组件不随收起卸载（保留输入框与滚动位置，引用到对话也要有地方插），收起时 `FloatingShell` 把它置为 `inert`。`insertIntoComposer` 经 `defineExpose` 给插件的引用流程。
- 从收起展开之后焦点落进输入框（等盖层撤掉再给，打开失败时不抢）；页面一加载就是展开的浮窗时不抢焦点。
- 点胶囊（指针移动 `< 5px` 或键盘 Enter / 空格）：发 `expand`。按住悬浮球拖动（移动 `>= 5px`）：进入拖拽态，通过 GPU `transform: translate3d(...)` 实时跟手且钳制在宿主舞台安全边界内（避开左栏、右岛、顶栏/标签栏与底栏），抬升投影至 `--shadow-float-dragging` 且不触发点击或选字；松手后自动吸附到最近的左/右边缘（离边 18px）并以 `{side, yRatio}` 持久化到 `localStorage`（`nbook.agent.companion-orb.v1`，视口缩放时按比例自动钳制）。
- **自动让位（Auto-Yield）**：悬浮球订阅跨插件避让区注册表（`nbook/shared/floating-avoid`）。当底部行内写作轻舱或收起条与悬浮球目标圆框（含 12px 缓冲距）重叠时，优先沿当前吸附边向上平滑滑移至轻舱顶缘上方 14px 安全处；上方空间不足时滑向无遮挡侧边；轻舱收起或高度回落后平滑滑回用户原本停放位置（若用户已在让位期间手动将球拖到新位置，则尊重用户的新落位，绝不强行弹回）。停靠按钮在 `float` 与 `dock` 之间切换，“收起”发 `update:mode("collapsed")`。`update:position`（拖动时）、`update:dockedWidth` 原样转自外壳。

## 状态

- 过渡一律取令牌，不用 `transition-all`，首次挂载不播入场：
  - chip 的名字展开与收起：`grid-template-columns` 在 `--motion-base` 与 `--ease-layout` 上过渡，同时背景色换；
  - 未读徽标出现与消失：`opacity` 与 `scale` 在 `--motion-base`、`--ease-spring`（离开取 `--motion-fast`、`--ease-dialog-leave`）；
  - 盖层淡入淡出见 `ContactCover.md` 的“状态”；
  - 三态之间的位移与缩放是 `FloatingShell` 的（`--motion-move`、`--ease-spring`），这里不重写；
  - 胶囊的呼吸光晕：`box-shadow` 的 4 秒循环（`--ease-loop`，`@keyframes` 写在本组件），不随用户操作变化；拖拽中暂停呼吸并抬升投影至 `--shadow-float-dragging`（`--motion-fast`、`--ease-layout`）；
  - 悬浮球贴边吸附与自动让位：`transform` 在 `--motion-move` 与 `--ease-layout` 上过渡，拖拽中关掉过渡保持 1:1 跟手，首次挂载不播飞入动画。
- 减弱动效（`prefers-reduced-motion: reduce`）：呼吸光晕与悬浮球位移过渡关掉，chip 与徽标的过渡留 `opacity` 与背景色。
- 联系人不能用、打开失败、正在打开、没有模型：由盖层表达（`ContactCover.md`）；联系人读不到、没有模型且没有联系人：空态。
- 加载：联系人还在读时对话照常画，读完且读不到才换成空态，不闪。

## 数据

```ts
type WritingCompanionProps = {
    /** 交给 `ConversationHost` 的全部属性（不含 `head` 与 `titleAction`），同 `MessagesHost`。 */
    conversation: Omit<ConversationHostProps, "head" | "titleAction">;
    /** 画对话的组件，缺省 `ConversationHost`。 */
    conversationView?: Component;
    /** `view` 位置的宿主与它的联系人打开流程（插件级，同消息视图）。 */
    host: SessionHost;
    opener: ContactOpener;
    providers: readonly {plugin: string; provider: OwnerProvider}[];
    /** 主对话接着的外部对话有没有没看过的回复，计入未读；不给就只数归属插件的。 */
    externalUnread?: (sessionId: string) => boolean;
    /** 有没有可用的模型：没有为 false，还没读到为 null。 */
    hasModel: boolean | null;
    /** 窗口的“接上模型”（`model-gate.ts`）：位置 `view`。 */
    modelConnect: ModelConnect;
    /** 揭示通道：确保搭子展开（`revealMessages`）。 */
    reveal: () => Promise<boolean>;
    report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    notify: (message: string) => void;
    /** 来自工作台（`CompanionHostProps`）。 */
    mode: CompanionMode;
    position: CompanionPosition | null;
    /** 轻浮窗缩放出的大小；null 按缺省。 */
    size: CompanionSize | null;
    /** 没拖动过时离视口右边、底边多远；null 是缺省的右下角。 */
    anchor?: CompanionAnchor | null;
    /** 此刻停靠得了；为假时“停靠到右侧”不可用、悬停写原因。缺省真。 */
    dockable?: boolean;
    topInset: number;
    bottomInset?: number;
    /** 宿主左侧栏占宽（px），用于钳制悬浮球舞台左缘。 */
    orbLeftInset?: number;
    /** 宿主右岛占宽（px），用于钳制悬浮球舞台右缘。 */
    orbRightInset?: number;
    /** 悬浮球顶部安全内距（px，避开顶栏与标签栏）；缺省同 `topInset`。 */
    orbTopInset?: number;
    /** 悬浮球落位持久化存储（缺省取 `localStorage`，测试可注入替身或 `null`）。 */
    orbStorage?: OrbStorage | null;
};

type WritingCompanionEmits = {
    "update:mode": [mode: CompanionMode];
    "update:position": [position: CompanionPosition];
    "update:size": [size: CompanionSize];
    "update:dockedWidth": [width: number];
};
```

暴露 `insertIntoComposer(text): boolean`：对话被盖住或没有对话时交回 false；`revealAndFocus(settled?)`：确保展开并把焦点放进输入框（盖着时等盖层撤掉），已经展开着也给。

## 隐藏通道理由

`state:local`：悬浮球当前拖拽瞬态、视口与圆框尺寸缓存及落位状态。`state:inject`：文字经 `useAgentPageText()` 取 agent 插件的翻译。`persist:local`：悬浮球的用户拖定吸附边与垂直比例（`nbook.agent.companion-orb.v1`）默认存进 `localStorage`（支持通过 `orbStorage` 注入替身），避免把高频拖拽的纯视觉角标状态耦合进工作台布局记录。`env:global`：窗口有没有焦点（“看到”的条件）由 `useWindowFocus()` 在 `window` 上听 `focus`、`blur`，悬浮球在 `window`/`document` 上听 `resize` 与拖拽指针事件，并订阅 `nbook/shared/floating-avoid` 避让区，卸载时全部摘掉。
