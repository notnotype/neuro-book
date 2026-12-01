---
标签: [state:local, state:inject]
标题: Bot 页左列
别名: ["bot 列表", "Bot rail"]
---

# BotRail

“Bot”页的左列（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 14）：一个 bot 一行，小圆头像加名字。行高、当前项的淡底色与键盘同 Profile 页的左栏（`agent` 的 `ProfileRail`），这里每行的图标换成 bot 的头像，也没有“新建”。

## 布局

定宽 164px 的一列，右边一条竖分隔线，自己竖向滚动。每行单行：18px 圆头像（`BotAvatar`）、名字（放不下截断，全名在 `title` 里）。`390×844` 下这一列由页面整个藏起来、换成顶上的下拉（见 `BotSettingsPage`），本组件不变形。

## 交互

- 点一行选中它。
- 焦点在某一行时，上、下方向键移到上一行、下一行并选中，Home、End 到第一行、最后一行；选中后焦点跟到新的当前行。到头不循环。
- 只有当前行在 Tab 序列里（其余 `tabindex=-1`）。

## 数据

```ts
/** 一行：头像地址已按头像版本拼好，没有图时为 null。 */
interface BotRailItem {
    id: string;
    name: string;
    avatar: string | null;
}

type Props = {
    /** 按列表顺序；必填。 */
    items: readonly BotRailItem[];
    /** 当前选中的 bot id；受控，必填。 */
    current: string;
};

type Emits = {
    /** 点了一行或键盘移到一行。 */
    (event: "select", id: string): void;
};
```

没有 slots、expose；不声明的属性落到根 `nav`。可观察的属性：根 `data-bot-rail`，每行 `data-bot-rail-item="<id>"`，当前行 `aria-current="page"`。

## 状态

- 当前行一层淡底色（`--overlay-item-active`），悬停一层更淡的叠色；底色的变化不过渡，同 Profile 页左栏（选中要当场可见）。
- 只有一个 bot 时照样是一列一行。空列表不会出现：没有 bot 时页面显示“还没有 bot”，不画左列。

## 不支持

- 不排序、不搜索、不新建 bot。

## 隐藏通道理由

- `state:local`：根元素的引用，选中后把焦点移到新的当前行。
- `state:inject`：经 `useBotsPageText()` 取左列的读屏名“Bot”。
