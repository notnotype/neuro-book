---
标签: []
别名: ["可折叠卡片", "Card"]
---

# CollapsibleCard

带框的单元：头部是图标、标题、对象摘要与状态，正文可折叠。需要框住的内容（提问、命令、任务清单、未登记的工具等）用它，使用方只提供正文，不再各自画框。

## 布局与交互

头部一行：图标（可选）、标题、等宽的单行摘要（放不下时省略号），右侧是状态（运行中转圈、成功、出错、等待）与折叠箭头（一个箭头，展开时转 90 度，过渡 `--motion-fast`）；`actions` 插槽在头部最右，点击它不触发折叠。传了 `expanded` 时头部整行是按钮，点击发出 `update:expanded`，可以写 `v-model:expanded`；没传时头部不可点击、正文常显。正文的展开与收起用 `Collapsible` 的高度与透明度过渡（`--motion-move`，减弱动效时同 `Collapsible`：时长归零，直接到位），收起的内容在动画结束后才卸载，首次挂载不播入场。`flush` 时正文不留内边距、与头部之间画一条细分隔线，下角跟着卡片的圆角裁：正文本身是满宽的块（例如 `CodeBlock` 的去外框用法）时用，卡片里不再套第二层框。出错时边框用危险色。键盘：可折叠时头部是按钮，Tab 到达，回车或空格切换；焦点是头部内的内嵌焦点线。窄屏同一结构，摘要先被省略；摘要收完还放不下时标题才截断（悬停看全文），状态与箭头始终在卡片里。

## 数据

```ts
type CollapsibleCardStatus = "running" | "waiting" | "success" | "error" | "neutral";

type CollapsibleCardProps = {
    /** 图标 class；不给就没有图标，标题顶到左边。 */
    icon?: string;
    /** 动作名，例如“运行命令”，必填。 */
    title: string;
    /** 操作对象的单行摘要，例如命令文本；默认空串，为空时不显示。 */
    subtitle?: string;
    /** 副标题悬停显示的完整文字（例如剥离前缀前的原始地址）；默认省略。 */
    subtitleTitle?: string;
    /** 默认 "neutral"。running 显示转圈，error 用危险色。 */
    status?: CollapsibleCardStatus;
    /** 受控展开状态；不传表示正文常显、头部不可点击。 */
    expanded?: boolean;
    /** 转圈的无障碍名称；不传时用 Spinner 的缺省文字。界面文字由调用方按语言传入。 */
    runningLabel?: string;
    /** 正文贴边（见“布局与交互”）；默认 false。 */
    flush?: boolean;
};

type CollapsibleCardEmits = {
    /** 点击可折叠卡片的头部时发出，携带期望的新状态。 */
    (e: "update:expanded", expanded: boolean): void;
};

type CollapsibleCardSlots = {
    /** 正文；折叠动画结束后卸载。 */
    default?: () => unknown;
    /** 头部右侧的操作，点击不会触发折叠。 */
    actions?: () => unknown;
};
```

没有 expose。未声明的 attribute、`class` 与 `style` 落到根节点。

## 状态与边界

- 展开状态由调用方持有，组件只发出 `update:expanded`（受控，同 `Collapsible` 的 `open` 与 `update:open`）。
- 卡片可以嵌套，使用方自己控制层数。
