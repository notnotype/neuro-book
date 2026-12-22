---
标签: []
---

# Kbd

`Kbd` 用语义化的 `<kbd>` 元素呈现一个或多个按键标记，适合在快捷键提示或操作说明中与正文并排使用。按键字符由插槽提供，组件不解析或执行快捷键。

## 布局与交互

组件只是给原生 `<kbd>` 挂 `.nb-ui-kbd` 与修饰类（`src/styles.css`），新代码直接写 `<kbd class="nb-ui-kbd">`，库里的 `QuickPick`、`SuggestionMenu`、`Button` 也是这样写的。内容保持单行，默认以等宽字体居中显示，`family="ui"` 时改用界面字体（`--font-ui`），具有控件描边、浅色表面和凸起阴影。尺寸可选 `sm`、`md`、`lg`（16、20、24px 高），分别增加最小宽度、内边距与字号；宽度可随按键文本增长。圆角取 `--radius-inline` 一档，不随控件圆角变。组件是展示内容，不接收焦点也不响应键盘输入。

## 数据

```ts
type KbdSize = "sm" | "md" | "lg";
type KbdFamily = "mono" | "ui";
type KbdTone = "default" | "inherit";

type KbdProps = {
    /** 键帽尺寸；默认 "md"。 */
    size?: KbdSize;
    /**
     * 字体；默认 "mono"。键名是拉丁字符时用 mono；内容混有中文词或整句本地化文案
     * （例如“空格”“Alt + ← / →”）时用 "ui"。
     */
    family?: KbdFamily;
    /**
     * 颜色；默认 "default"（控件描边、浅色表面、凸起阴影）。"inherit" 跟着所在元素的字色：底是字色的 14%、
     * 无描边无阴影、字是字色的 75%，放进有色按钮（`Button` 的 `kbd` 用它）里不会是一块亮白。
     */
    tone?: KbdTone;
};

type KbdEmits = Record<never, never>;

type KbdSlots = {
    /** 按键文字或符号；可省略。 */
    default?(): unknown;
};
```

无 expose API。未声明 attrs、`class` 与 `style` 按 Vue 默认行为透传至根 `<kbd>`。组件没有隐藏通道。

## 状态与边界

组件没有受控值、禁用、只读、加载、错误或空数据状态。空插槽会呈现空键帽；复合按键的分隔符和平台差异由调用方提供。

## 不支持

- 不负责快捷键注册、键盘事件监听、按键名称本地化或平台检测。
