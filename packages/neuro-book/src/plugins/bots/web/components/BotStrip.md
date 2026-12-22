---
标签: [state:local, state:inject]
标题: Bot 页顶上的一排 Bot
别名: ["bot 列表", "Bot strip"]
---

# BotStrip

“Bot”页最上面的一排（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 14、26）：一个 bot 一格，小圆头像加名字，选中的放在纸上；后面跟着“添一位”。选择用 nb-ui 的 `SegmentedControl`（`wrap`、`size="touch"`），头像画在它的 `option-prefix` 插槽里。

## 布局

一道 44px 高的浅槽，各格按名字的宽度排，每格最宽 220px，名字放不下截断、全名在 `title` 里。bot 多到一行放不下时在槽里折行，不横向滚。“添一位”是紧跟在槽后面的幽灵按钮，前面一圈与头像同大的虚线圆，放不下时整个换到下一行。`390×844` 下同样折行，不变形。

## 交互

- 点一格选中它。
- 焦点在一格上时，方向键移到相邻的一格并选中（到头回到另一头），Home、End 到第一格、最后一格；只有选中的一格在 Tab 序列里。
- “添一位”发 `create`，不在方向键的次序里。
- `focusItem(id)`：焦点放到这一格上（建完、删完之后用）。

## 数据

```ts
/** 一格：头像地址已按头像版本拼好，没有图时为 null。 */
interface BotStripItem {
    id: string;
    name: string;
    avatar: string | null;
}

type Props = {
    /** 按列表顺序；必填。 */
    items: readonly BotStripItem[];
    /** 当前选中的 bot id；受控，必填。 */
    current: string;
};

type Emits = {
    (event: "select", id: string): void;
    (event: "create"): void;
};

type Expose = {
    focusItem(id: string): void;
};
```

没有 slots；不声明的属性落到根节点。可观察的属性：槽 `data-bot-strip`（`role="radiogroup"`），每格 `role="radio"`、`data-value="<id>"`，选中的 `aria-checked="true"`；“添一位” `data-bot-create="strip"`。

## 状态

选中、悬停、焦点的样子都是 `SegmentedControl` 的。只有一个 bot 时照样是一格。没有 bot 时页面显示“还没有 bot”，不画这一排。

## 不支持

- 不排序、不搜索，不画置顶（bots.md 输出 26：按 `list()` 的次序）。
- 不在这里删：删除在详情卡的末尾。

## 隐藏通道理由

- `state:local`：根元素的引用（`focusItem` 按 id 找那一格）。
- `state:inject`：经 `useBotsPageText()` 取读屏名与按钮文字。
