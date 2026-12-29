---
标签: [state:inject]
别名: ["设置卡片", "设置分组", "Settings Group"]
---

# SettingsGroup

设置页里的一组：上面一行组标题（右边可以放操作），下面一张卡片，卡片里一行一项，行与行之间一条从左内边距画到右内边距的细线。设置窗口的通用列表和插件自己画的设置页都用它，几页排在一起时标题、卡片、行的左右边都对得上（[`settings/settings-window.md`](../../../../../docs/specs/settings/settings-window.md) 输出 3、9）。

## 布局

- 标题行高 36px，离卡片 10px；相邻的两组之间 28px。没有标题也没有操作时只画卡片。
- 看着一本书、而整个分区只有所有作品共用的一份时，设置窗口经注入的说明让它在标题右边、操作前面写“所有作品共用”；不在窗口里时没有。
- 卡片圆角取 `--radius-panel`，左右内边距 16px；行自己不留左右边距。默认插槽里的每个直接子元素算一行，从第二行起上面画线，所以不要在卡片里再包一层容器。
- `bare`：里面是自己画版面的内容（预览、图表），不留左右内边距、不画线。
- 卡片是宽度容器（`container-type: inline-size`），里面的控件可以按它的宽度排。

## 约束

- 卡片里不再放第二层卡片：要分段就用两组。
- 不管配置项的规则：一项设置用 [`SettingsRow`](./SettingsRow.md)，一个动作用 [`SettingsActionRow`](./SettingsActionRow.md)。

## 数据

```ts
type Props = {
    /** 组标题；缺省没有标题。 */
    title?: string | null;
    /** 不留左右内边距、不画行间的线；缺省 false。 */
    bare?: boolean;
};

type Slots = {
    /** 卡片里的内容，每个直接子元素是一行。 */
    default(): unknown;
    /** 自定义组标题（例如带品牌图标的标题）；不给时显示 `title` 文字。 */
    title?(): unknown;
    /** 标题右边的操作。 */
    actions?(): unknown;
};
```

## 隐藏通道理由

- `state:inject`：“所有作品共用”由设置窗口按当前范围决定，页面作者不该为它接线。
