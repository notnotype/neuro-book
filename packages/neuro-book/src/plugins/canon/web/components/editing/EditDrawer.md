---
标签: [state:inject, env:portal]
别名: ["编辑与溯源抽屉", "Edit Drawer"]
---

# EditDrawer

条目页右侧的编辑与溯源抽屉（w00066 t17 定稿 `canon-final` 的“书房批注便笺”）：改一个值、看它的来历都在这里。原来的确认条在分页内容上面占一行、把下面的卡片推下去；抽屉浮在页面右边，条目页的版面一像素不动，改的时候还能看着卡片。

## 布局与交互

- 建在 nb-ui `SidePanel` 的悬浮外观上（四边留 12 像素、宽 460、窗口窄时不超过宽度减去两边留白）：非模态，页面不压暗、照常能滚能看；点外面不关（改到一半点了别处不丢填的内容）。从右边滑入、滑出，减弱动效时直接出现与消失（`SidePanel` 的配方）。
- 头部：条目与模块名（`kicker`，弱色小字，“星瑕 · 人物”）、字段名（标题，展示字体、单行截断）、有没保存的改动时标题后一个警告色圆点；右端“关闭”；下面一条发丝线。
- 上半（默认插槽）是编辑：宿主放 `ConfirmBar` 的 `drawer` 排法。只看来历时没有这一块。
- 下半（`ledger` 插槽）是“演变来历”：宿主放这个值的 `OriginList`；标题右端写“共 N 步”（`steps`）。来历是往上叠一层的浅纸，与编辑之间不画线，靠明度分开。
- 关闭：点“关闭”、焦点在抽屉里按 Esc（编辑器自己已经处理过的 Esc 不算：编辑器的 Esc 是取消，宿主照样收起）都发 `close`，由宿主放弃编辑并改 `open`。收起以后焦点回到打开它的值的按钮：宿主按路径找回（`SidePanel` 没有触发器，不自己还焦点）。
- 读屏：对话框角色，名字是“某某的编辑与来历”。

## 数据

```ts
interface EditDrawerProps {
    open: boolean;
    /** 字段的显示名。 */
    title: string;
    /** 这个值属于哪个条目的哪个模块；默认空，不写。 */
    kicker?: string;
    /** 有没保存的改动；默认 false。 */
    dirty?: boolean;
    /** 来历一共几步；默认 null，不写。 */
    steps?: number | null;
}

interface EditDrawerEmits {
    (event: "close"): void;
    (event: "closed"): void;
}
```

插槽：默认插槽是编辑，`ledger` 是来历。

## 状态

- 打开与收起：`SidePanel` 的滑入滑出。抽屉开着时换一个值（点了另一个值）不收起，只换内容，外框不动。
- 未保存圆点：出现与消失时透明度 `--motion-fast`、缩放 `--motion-move`、`--ease-layout`，占位不变；减弱动效时只淡入淡出。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口（命名空间 `nbook.canon`）。
- `env:portal`：内容经 `SidePanel` 传送到 `body`，脱离条目页滚动区的裁剪；测试与宿主在 `document` 里找它。
