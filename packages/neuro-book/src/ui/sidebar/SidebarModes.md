---
标签: []
别名: ["侧栏看法切换", "Sidebar Modes"]
---

# SidebarModes

左侧栏分节头里换看法的一小排字，跟在标题后面：设定的“目录树 / 按分类”。头只有 36px 高、右边还有几枚图标按钮，放不下 [`ViewSwitch`](../../../../nb-ui/src/components/controls/ViewSwitch.md) 的浮纸选块；别处换看法照旧用 `ViewSwitch`。

- 没有底槽、没有选块：选中的一项加粗、用强调色，别的弱化色。粗体的宽一直占着，换选中时旁边的字不挪。
- 语义是单选组（`radiogroup`、`radio`、`aria-checked`），一个 Tab 停靠点，方向键换一项并选中。
- 颜色按 `--motion-fast` 过渡；窄到放不下时文字截断，悬停写全名。

```ts
type Props = {
    /** 这一组的可访问名称。 */
    label: string;
    options: readonly {readonly value: string; readonly label: string}[];
    /** v-model：选中的那一项的 `value`。 */
    modelValue: string;
};
type Emits = {(event: "update:modelValue", value: string): void};
```
