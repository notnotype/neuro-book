---
标签: []
---

# IconButton

`IconButton` 是只承载一个紧凑图标动作的按钮，适合工具栏、列表行和窗口 chrome。它与 `Button` 的区别是尺寸固定为正方形、默认不显示文字；组件会把 `ariaLabel` 优先作为可访问名称，没有时回退到 `title`。

## 布局

按钮是固定正方形的 inline-flex：`2xs` 为 14×14px（图标 12px，用在整行可点的标题行里当展开标记，离裁切边至少 4px），`xs` 为 24×24px（一行 32px 的头部里用，四周各留 4px，外扩的焦点环（宽 2 加缝 2）不被头部所在的面板裁掉），`sm`、`md` 的边长取主题的 `--control-h-sm`、`--control-h-md`（nbook 是 28、34px），与同档的 `Button`、`Select` 放在一行时同高，`lg` 为 38×38px，`touch` 是触控档，44×44px（手指的约束，不是密度偏好，不取主题令牌；手机与触控场景用它，调用方不再覆写尺寸或加一层 44px 的外壳）。`xs` 和 `sm` 的圆角取 `--radius-button-sm`，`md` 取 `--radius-button-md`，`lg` 与 `touch` 取 `--radius-button-lg`（缺省 6、8、10px，nbook 是 10、12、12px），`2xs` 是 4px。`2xs`、`xs`、`lg`、`touch` 的边长不随主题变：它们放在定宽的竖条与定高的头部里（活动栏 48px 宽、32px 的面板头），随主题长高会被裁。图标和默认插槽内容在正方形内居中，不换行；按钮不会根据内容扩张。窄屏仍保持正方形，连续按钮应由父级安排间距，内容过多时由父级处理布局。

## 交互

- 点击按钮触发原生 `click`；组件本身不发业务事件。
- `as` 不写时根是 `<button type="button">`；写 `"a"` 或路由库的链接组件（`:as="RouterLink" :to="…"`）时根是带 `aria-label` 的链接，`href`、`to` 等经 attribute 透传，不写 `type`。去另一页的图标按钮（例如顶栏的书架）用它。禁用的链接没有原生 `disabled`：写 `aria-disabled="true"` 与 `tabindex="-1"`，鼠标点不到，键盘或程序触发的点击在捕获阶段被截断（含链接组件自己的导航监听）。
- `variant` 提供 `default`、`danger`、`accent`、`secondary` 和 `primary` 五种颜色层级：
  - `default` 常态透明、图标取次要文字色；悬停出现淡底、图标转 `--text-main`，按下底色再深。
  - `danger` 与 `accent` 常态透明，图标分别取 `--text-muted` 与 `--accent-text`；悬停出现对应状态色或强调色的淡底，图标转为该色，按下底色加深。
  - `secondary` 常态就有 `--text-main` 的淡色半透明底，悬停与按下依次加深。
  - `primary` 同 `Button` 的主按钮：强调色实底、反色图标，悬停加深并带投影（同一组 `--button-primary-shadow*` 令牌）。给窄处只剩图标的主操作用（例如只有加号的“新建”）。
- 按下时整体缩小到 0.93，`disabled` 时不缩放。
- `disabled` 为真时使用原生 disabled，不响应点击，并显示降低透明度的禁用态。`primary` 禁用时换成次按钮的禁用样子（同 [`Button`](Button.md)）。
- 可通过鼠标或键盘 Tab 聚焦；原生按钮支持 Enter/Space 激活。组件挂载、卸载时不主动转移焦点。
- 焦点缺省画隔一道缝的实线外环（同 `Button`）；`focusRing="inset"` 时画内嵌焦点线，给填满所在的条、四周没有余地的按钮用（外环会被条裁掉）。
- `title` 同时提供浏览器悬停提示和在缺少 `ariaLabel` 时的可访问名称；明确的 `ariaLabel` 优先于 `title`。

## 数据

```ts
export type IconButtonVariant = "default" | "danger" | "accent" | "secondary" | "primary";
export type IconButtonSize = "2xs" | "xs" | "sm" | "md" | "lg" | "touch";
export type FocusRingStyle = "outer" | "inset";

type IconButtonProps = {
    /** 浏览器悬停提示；默认空字符串；也作为 aria-label 的回退 */
    title?: string;
    /** 可访问名称；默认空字符串；非空时优先于 title */
    ariaLabel?: string;
    /** 视觉变体；默认 "default" */
    variant?: IconButtonVariant;
    /** 正方形尺寸；默认 "md"；"touch" 是 44×44 的触控档 */
    size?: IconButtonSize;
    /** 是否禁用；默认 false；as 不是 button 时改写 aria-disabled */
    disabled?: boolean;
    /** 由 nb-ui 图标系统消费的图标 class；默认空字符串 */
    iconClass?: string;
    /** 焦点画法；默认 "outer"（隔一道缝的实线外环），"inset" 画内嵌焦点线 */
    focusRing?: FocusRingStyle;
    /** 根元素或组件；默认 "button"；写 "a" 或链接组件得到按钮外观的链接 */
    as?: string | Component;
};

type IconButtonEmits = {};

type IconButtonSlots = {
    /** 图标或其它按钮内容；可选 */
    default?: () => unknown;
};
```

没有声明 Vue emits，原生事件通过根元素（缺省 `<button type="button">`）使用。没有 `expose` API。外部传入的 `class` 经 `cn()`（`tailwind-merge`）与组件默认类合并，可安全覆盖圆角、尺寸与底色；其余未声明的 attribute 与 `style` 透传到根元素（`as` 是组件时由它再落到它渲染的元素）；唯一 slot 是默认插槽，没有具名扩展口。

## 状态

- 默认：图标居中，按 `variant` 显示颜色与悬停反馈。
- 禁用：不可操作、不可按下缩放，显示降低透明度；`as` 不是 button 时靠 `aria-disabled`（见“交互”）。
- 只读、加载、出错、空数据：组件没有统一状态；没有内置 loading，业务状态由父组件控制内容或 disabled。

## 不支持

- 不支持自动生成图标或标签；`iconClass` 和默认插槽都为空时不会提供可见图标。纯图标使用必须保证 `ariaLabel` 或 `title` 至少有一个可读名称。
- 不支持 submit/reset 语义，根是按钮时始终是 `type="button"`；不支持内置路由，`as` 只换根元素，跳转由链接组件负责。
- 不支持内置确认、请求或 tooltip 组件；title 只使用原生提示。
