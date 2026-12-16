---
标签: []
---

# Chip

`Chip` 是一枚可以移除的小标签：已选的筛选条件、已加入的收件人。整枚是一个按钮，点哪里都移除；它不是只读的状态徽标（那是 `Badge`），也不是输入框里随打字增减的标签（那是 `TagInput`）。

分工：`Badge` 只读，附在标题或列表项旁；`Chip` 是一个条件、一个选择，用户可以把它拿掉；`TagInput` 是输入框，标签与输入在同一个框里增删。

## 布局

按内容宽度横向排列、不收缩、不换行：文字，后面跟一个 `×`（`i-lucide-x`，装饰性）。圆角取 `--radius-tag`（跟着主题的控件圆角，nbook 下 5px），描边宽 `--border-w`，文字取 `--weight-medium`。

| `size` | 高度 | 字号 | 左右内边距 | `×` 大小 |
| --- | --- | --- | --- | --- |
| `xs` | 24px（定值，同 `Button` 的 `xs`） | `--text-xs` | 8px | 12px |
| `sm`（缺省） | `--control-h-sm` | `--text-sm` | 10px | 14px |

`tone` 选配色：`neutral` 是正文色字、`--text-main` 8% 的淡底与 `--border-color` 描边；`accent` 是强调色往正文色混一截的字色（同 `Badge`，亮暗两态都到 4.5:1）、强调色 12% 的淡底与 30% 的描边。`×` 比文字淡一档，悬停与聚焦时变成与文字同色。

`color` 给一个任意的 CSS 颜色（分类色），与 `tone` 互斥，同时给时 `color` 优先：字色是分类色 45% 加正文色 55%，底 12%（悬停 20%）、描边 30%，配方同 `Badge` 的“分类色”，对比度只对测过的色板保证。`shape="pill"` 把圆角换成全圆，缺省 `rect` 是标签圆角。

文字很长时在芯片内截断（芯片自己不超出父级给的宽度），`×` 始终留在右端。几枚芯片并排的换行、间距由调用方的容器决定。

在 `390×844` 窄屏中不改变结构；24px 高达到“指针目标不小于 24×24”（开发规范第 5 节第 10 条）的底线，手指要更大的触控目标时由调用方给间距，库没有触控档。

## 交互

- 点击或键盘激活（Enter、空格）发出 `remove`。组件不自己消失：宿主收到事件后从数据里拿掉这一项。
- 悬停与按下有底色加深，按下轻微缩小（减弱动效时不缩）；时长 `--motion-fast`、曲线 `--ease-layout`。
- 焦点环用 `nb-ui-focus-ring`，键盘聚焦才画。
- 不做 Backspace、Delete 删除芯片的键位：芯片之间的方向键漫游与删除后焦点去哪，在一排芯片作为一个整体（`TagInput`）时才有意义；单枚按钮只响应激活键。宿主要按下 Delete 就删，自己在容器上监听。
- 可访问名称：`removeLabel` 给了就写成按钮的 `aria-label`（例如“移除 玄幻”），读屏念“移除 玄幻，按钮”；没给就取可见文字，读屏只念“玄幻，按钮”，不说明点了会移除。库里没有缺省文案（避免把一种语言写进组件），所以 `removable` 的芯片应当总是给 `removeLabel`。`×` 对读屏隐藏。

## 数据

```ts
type ChipSize = "xs" | "sm";
type ChipTone = "neutral" | "accent";
type ChipShape = "rect" | "pill";

type ChipProps = {
    /** 可以移除：画 ×、整枚是按钮、点击发出 remove。缺省 false，此时是一枚静态芯片（span）。 */
    removable?: boolean;
    /** 按钮的可访问名称，例如“移除 玄幻”；只在 removable 时起作用，缺省取可见文字。 */
    removeLabel?: string;
    /** 尺寸；缺省 "sm"。 */
    size?: ChipSize;
    /** 色调；缺省 "neutral"。 */
    tone?: ChipTone;
    /** 分类色，任意 CSS 颜色；与 tone 互斥，同时给时它优先；缺省不给。 */
    color?: string;
    /** 形状；缺省 "rect"（标签圆角），"pill" 全圆。 */
    shape?: ChipShape;
};

type ChipEmits = {
    /** 点击或键盘激活可移除的芯片时发出；静态芯片不发。 */
    (event: "remove"): void;
};

type ChipSlots = {
    /** 芯片的文字。 */
    default(): unknown;
};
```

无 expose API。透传属性（`class`、`style`、`data-*`、`aria-*`）落在根元素上。

## 状态

- 默认、悬停、按下、聚焦：见“交互”。
- 禁用：不支持（要保留但不可移除的条件，不用 `removable`，画成静态芯片）。
- 静态芯片（不给 `removable`）：根是 `<span>`，没有 `×`、不可聚焦、没有悬停与按下反馈；外观与 `removable` 的同尺寸同色调一致，所以一排里可以混放“可移除”与“固定”的条件。
- 加载、空、错误：没有。

## 样式类名

根元素的类名是 `nb-ui-chip`（变体 `nb-ui-chip--*`、关闭图标 `nb-ui-chip__close`）。不叫 `nb-chip`：nb-markdown 的行内小块已经用了 `.nb-chip`，它的样式没有放进 CSS 层，会盖掉这里的内边距、圆角与外边距，页面里同时加载两者时 Chip 的外观就不对（w00063 t45 在 Lab 里量到圆角、内边距被盖掉）。

## 不支持

- 不支持图标、头像、计数、点（要这些用 `Badge`）。
- 不支持 Backspace、Delete 键位、芯片之间的方向键漫游、拖动排序。
- 不支持把整枚芯片渲染成链接或做成选择开关（切换选中的“筛选按钮”是 `ToggleGroup` 或 `Button`，不是 `Chip`）。
- 不支持触控档（44px）。
