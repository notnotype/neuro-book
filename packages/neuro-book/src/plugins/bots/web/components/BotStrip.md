---
标签: [state:local, state:inject]
标题: Bot 页顶上的一排 Bot
别名: ["bot 列表", "Bot strip"]
---

# BotStrip

“Bot”页最上面的一排（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 14、26）：一个 bot 一枚无底槽浮纸快切项，28px 圆角方头像加名字，选中项独立浮起呈温润暖纸面；后面跟着“添一位”。不套浅灰底槽分段条，与对话头高频 Bot 小头像快切风格统一。

## 布局

无外底槽，每项高 44px，按名字宽度排布，单格最宽 `min(220px, 100%)`，名字放不下截断、全名在 `title` 里；文字按粗体预留宽度，切换选中时相邻项保持 0px 挪位。bot 多到一行放不下时自动折行，不横向滚动。“添一位”紧跟在列表后面，前面是与头像同尺寸、同圆角（7px）的虚线方框，放不下时整个换到下一行。`390×844` 下同样折行，不变形。

## 交互

- 点一格选中它。
- 焦点在一格上时，方向键（左/右、上/下）移到相邻的一格并选中（到头回到另一头），Home、End 到第一格、最后一格；只有选中的一格在 Tab 序列里。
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

没有 slots；不声明的属性落到根节点。可观察的属性：容器 `data-bot-strip`（`role="radiogroup"`），每格 `role="radio"`、`data-value="<id>"`，选中的 `aria-checked="true"`；“添一位” `data-bot-create="strip"`。

## 状态

- 选中项消费 `--surface-elevated` 独立浮起并带细描边与轻阴影，悬停显淡底，背景、边框、文字色与阴影使用 `--motion-fast` / `--ease-layout` 过渡（减弱动效时关闭过渡）。
- 只有一个 bot 时照样是一格。没有 bot 时页面显示“还没有 bot”，不画这一排。

## 不支持

- 不排序、不搜索，不画置顶（bots.md 输出 26：按 `list()` 的次序）。
- 不在这里删：删除在详情卡的末尾。

## 隐藏通道理由

- `state:local`：根元素的引用（`focusItem` 按 id 找那一格）。
- `state:inject`：经 `useBotsPageText()` 取读屏名与按钮文字。
