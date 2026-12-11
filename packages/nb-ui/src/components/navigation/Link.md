---
标签: []
别名: ["链接", "TextLink", "Anchor"]
---

# Link

`Link` 是行内文字链接：没有内边距与底色，字号、字重、行高随所在的文字，只带链接色、下划线与焦点环。放在句子里、说明行里，或单独成一行的一句话链接。要按钮外观的链接用 [`Button`](../controls/Button.md) 的 `as`；导航栏、页脚的链接列表、整张可点的卡片与列表标题有各自的画法，不用它。

## 布局

根元素就是链接本身，行内排版，圆角取 `--radius-inline`（只在焦点环上看得到）。换行、截断、外边距、字号与字重由调用方经 class 给。

## 交互

- `underline="hover"`（默认）静止时没有下划线，悬停时出现；`underline="always"` 静止时带 1px 下划线（离基线 3px），悬停时加粗到 2px。链接混在同色阶的句子里、只靠颜色分不清时用 `always`。
- 键盘聚焦时画 nb-ui 的焦点环；放在裁剪溢出的容器里、外扩的光晕会被切掉时用 `focusRing="inset"`。

## 数据

```ts
type LinkTone = "accent" | "inherit";
type LinkUnderline = "hover" | "always";

interface LinkProps {
    /** 字色：链接色，或随所在文字；默认 "accent"。 */
    tone?: LinkTone;
    /** 下划线什么时候出现；默认 "hover"。 */
    underline?: LinkUnderline;
    /** 焦点画法；默认 "outer"。 */
    focusRing?: "outer" | "inset";
    /** 渲染成什么元素或组件；默认 "a"。路由链接传 `RouterLink`，不跳转的动作传 "button"。 */
    as?: string | Component;
}

interface LinkSlots {
    /** 链接文字。 */
    default?: () => unknown;
}
```

其余属性与监听透传到根元素：`href`、`target`、`rel`，`RouterLink` 的 `to`，按钮的 `type`、`disabled`。本库不依赖路由器，`RouterLink` 由调用方传进来：

```vue
<Link href="https://example.com" target="_blank" rel="noopener">帮助</Link>
<Link :as="RouterLink" to="/terms" underline="always">用户协议</Link>
<Link as="button" underline="always" :disabled="busy" @click="switchAccount">换个账号</Link>
```

## 状态与边界

`as="button"` 时去掉按钮的原生外观，字体随所在文字，`type` 缺省 "button"（放在表单里点它不提交）；原生 `disabled` 时变淡、指针不变手型。链接（`<a>`）没有禁用态：暂时去不了的地方不画成链接。

## 不支持

- 不提供尺寸档、图标插槽与外链图标；要图标时写在默认插槽里。
- 不提供链接的禁用态与访问过（`:visited`）的颜色。

## 上游边界

多态根用 Reka UI 的 `Primitive`；路由跳转、`href` 生成与当前路由类名由传入的组件负责。
