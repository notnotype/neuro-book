---
标签: []
---

# Badge

`Badge` 是行内状态徽标，用于在标题、列表项或操作旁附加简短分类、状态或计数。它把状态色调、实心/柔光/镂空外观、尺寸、圆点和图标组合在一个紧凑元素中，内容由默认插槽提供。

## 布局与交互

徽标按内容宽度横向排列、不收缩、不换行；可选状态圆点、图标、默认插槽文字和末尾计数依次出现。`size` 选择紧凑或标准尺寸。`variant` 控制实心、柔光或透明描边表面；`tone` 控制中性、强调、信息、成功、警告或危险色（信息色取 `--status-info`，用于不表示成败的提示性状态，例如“有新版本可更新”“正在进行”；与 `accent` 分开：`accent` 只给选中、当前与主操作）。实心是状态色实底配 `--text-inverse` 反色文字，带一圈淡反光边和轻微底影；warning 色调基于状态警告色加深，保证反色文字读得清。柔光与镂空的字色是状态色往 `--text-main` 混一截（65% 状态色）：状态色直接当小字的字色在浅底上只有 2.9 到 3.9:1，混了之后亮暗两态都到 4.5:1 以上（2026-11-10，开发者面板 axe 实测后改）。圆角 `md` 取 `--radius-control`，`sm` 比它小 2px。圆点带同色微光，计数是文字右侧一个等宽小块。

### 分类色

`color` 给一个任意的 CSS 颜色（例如视角、人物的分类色），与 `tone` 互斥，同时给时 `color` 优先。写进的就是上面那四个外观变量：字色是分类色 45% 加正文色 55%，柔光底 12%、描边 30%，实心底是这个颜色本身。给了 `color` 而没写 `variant` 时缺省 `soft`，不是 `solid`：浅色分类色配反白字在亮色主题里只有 1.5 到 2.1:1。`solid` 加 `color` 仍可以写，对比度由调用方负责。对比度只对测过的色板保证（`category-color.test.ts`：视角色板的八个深色与黄、青柠、薄荷、粉、橙、蓝、红、青，柔光外观在亮暗两个主题里都不低于 4.5:1），很浅的颜色由调用方选深一档。颜色字符串无效时浏览器忽略这几个变量，徽标回到缺省的灰。

组件是静态展示元素，没有点击或键盘交互，不增加状态语义 role。

## 数据

```ts
type BadgeTone = "neutral" | "accent" | "info" | "success" | "warning" | "danger";
type BadgeVariant = "solid" | "soft" | "outline";
type BadgeSize = "sm" | "md";

type BadgeProps = {
    /** 状态色调；默认 "neutral"。 */
    tone?: BadgeTone;
    /** 表面变体；默认 "solid"，给了 color 时默认 "soft"。 */
    variant?: BadgeVariant;
    /** 分类色，任意 CSS 颜色；与 tone 互斥，同时给时它优先；默认不给。 */
    color?: string;
    /** 尺寸；默认 "md"。 */
    size?: BadgeSize;
    /** 是否在文字前显示同色圆点；默认 false。 */
    dot?: boolean;
    /** 图标 CSS class；默认空字符串，不显示图标。 */
    iconClass?: string;
    /** 末尾计数；默认 undefined，不渲染计数。0 与空字符串也会渲染。 */
    count?: number | string;
};

type BadgeEmits = Record<never, never>;

type BadgeSlots = {
    /** 徽标主要文字；可省略。 */
    default?(): unknown;
};
```

无 expose API。未声明 attrs、`class` 与 `style` 按 Vue 默认行为透传至根 `span`。徽标本身不声明隐藏通道。

## 状态与边界

组件没有受控状态、禁用、只读、加载、错误或空数据状态。空默认插槽时仍可单独呈现圆点、图标或计数；所有内容为空时只留下徽标外观。

## 不支持

- 不为圆点、图标或计数自动生成可访问名称，也不推断这些内容的业务含义。
- 不提供交互、动画状态控制、计数上限或数字格式化。
