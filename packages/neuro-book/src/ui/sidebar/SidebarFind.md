---
标签: []
别名: ["侧栏查找框", "Sidebar Find"]
---

# SidebarFind

左侧栏视图头上的查找框：目录找章与拍点、设定找条目、项目找文件，三处同一种长相与按键。它只是一格输入，找什么、找到以后画什么由使用方管。

## 布局与交互

- 高 30px，绝对定位，盖在标题的位置上；右边的按钮不动；栏窄到放不下提示文字时，使用方给 `cover`，把左边几枚按钮一起盖住（它们占着位置、不可聚焦）。框里没有图标（按下的那枚按钮已经说明在做什么），右端一枚 24px 的关闭。
- 打开时从右往左展开（`--motion-move`），收起直接淡出（`--motion-fast`）；减弱动效时只淡入淡出。
- Escape 与关闭按钮发 `close`，回车发 `submit`，向下键发 `down`；输入法组字时的按键都归输入法。
- 焦点由使用方在打开之后调 `focus()`，收起之后还给打开它的按钮。

放它的头要是 `inline-size` 容器，且有定位的祖先：祖先是按钮那一格时用缺省值；祖先是整行头时在头上写 `--sidebar-find-right`（离右缘多远）与 `--sidebar-find-gap`（容器宽里让出的总数）。

## 数据

```ts
type Props = {
    open: boolean;
    /** 往右多盖住这么宽（px），默认 0。 */
    cover?: number;
    /** 输入框的可访问名称。 */
    label: string;
    placeholder: string;
    closeLabel: string;
    /** v-model：框里的字。 */
    modelValue: string;
};
type Emits = {
    (event: "update:modelValue", value: string): void;
    (event: "close"): void;
    (event: "submit"): void;
    (event: "down"): void;
};
type Expose = {focus(): void};
```

未声明的 attrs 落在输入框上（测试与使用方的 `data-*`）。
