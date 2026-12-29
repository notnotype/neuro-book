---
标签: [state:inject]
别名: ["阅读设置", "Aa 面板", "Reader Settings"]
---

# ReaderSettings

阅读设置（Aa）的面板内容：把阅读偏好的每一项画成可改的控件，每次修改发出完整的新偏好。外壳由宿主决定：桌面放在 `Popover`，手机放在底部 `Drawer`。偏好的取值与存储在核心（`ReaderPrefs`、`createReaderPrefs`），本部件不存。行为合同见 [`site.novels`](../../../../docs/specs/site/novels.md) 输出 14。

## 布局

自上而下分三组，组间用分隔线：阅读方式；字号、行距、段距、正文列宽、字体；主题、章扉版式、段评开关。每行左边是 60px 的标签、右边是控件（阅读方式、字号、行距、段距、正文列宽、字体与章扉版式均为无底槽独立浮纸选块 `ChoiceGroup`）。字号行是“A−”按钮、四档选块、“A＋”按钮。主题是三个等宽按钮，各带一块浅色或深色纸面色的小圆点，选中的带对勾。桌面再多一个“快捷键”小节（键位写在 `Kbd family="ui"` 里，因为内容含中文“空格”），最后一行右下角是“恢复默认”。

- 手机（`isMobile`）不画“正文列宽”与“快捷键”；`hideMeasure` 可在别处也隐藏列宽。
- `canSpread` 为假时不给“双页”档；偏好里是双页时显示成“单页”（偏好本身不改）。

## 交互

- 定值选块（`ChoiceGroup`）、字号按钮、主题按钮、开关每改一项就发出 `update:prefs`，值取自核心的 `*_VALUES`；不在取值表里的输入被忽略。
- 字体三选：宋体、楷体、黑体，值是 `serif`、`kai`、`sans`；旧存档里的 `serif`、`sans` 照旧有效。
- “A−”“A＋”按核心的 `stepFontSize` 走一档，到头时按钮禁用并有提示。
- “恢复默认”发出 `reset`，由宿主决定恢复哪些项；偏好已是缺省值时禁用。
- 键盘走各 nb-ui 控件自带的行为；部件出现与消失时不主动移动焦点。

## 数据

```ts
type ReaderSettingsProps = {
    /** 当前偏好快照；必填 */
    prefs: ReaderPrefs;
    /** 能否双页；必填 */
    canSpread: boolean;
    /** 手机；默认 false */
    isMobile?: boolean;
    /** 强制隐藏正文列宽；默认 false */
    hideMeasure?: boolean;
};

type ReaderSettingsEmits = {
    /** 任一项变化，完整的新偏好 */
    (event: "update:prefs", next: ReaderPrefs): void;
    (event: "reset"): void;
};
```

没有插槽与 expose；attrs 落在根 `div`。控件带 `data-reader-setting`（`mode`、`font-dec`、`font-size`、`font-inc`、`line-height`、`para-spacing`、`measure`、`font-family`、`theme`、`folio`、`show-paragraph-comments`、`reset`），主题按钮带 `data-reader-theme-option`，供 e2e 取点。

## 状态

偏好为缺省值时“恢复默认”禁用；字号到头时对应按钮禁用。没有加载、出错、空数据状态。

## 不支持

不存偏好；不改站点外观，选主题只在偏好里记 `theme`，由宿主接去改站点外观。

## 注意事项

主题的预览色取自 nbook 主题包的浅、深两套纸面色：预览画的是“选了会变成什么”，不是当前站点的颜色。宿主换了自己的主题包时，这里要一起改。
