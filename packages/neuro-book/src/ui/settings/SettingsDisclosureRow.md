---
标签: [state:stateless]
别名: ["可展开的设置行", "Settings Disclosure Row"]
---

# SettingsDisclosureRow

[`SettingsGroup`](./SettingsGroup.md) 里能点开的一行：平时一行写名字、一行小字与状态，点开后详情在这一行下面就地展开。一组同类的东西各有自己的详情时用它：一家家服务商、一个个岗位。只有一项设置时用 [`SettingsRow`](./SettingsRow.md)。

## 布局

- 整行是一个按钮，最少 60px 高；按钮铺满卡片的宽，里面的字与别的行左右对齐。左起：`leading` 插槽、名字（后面跟 `badge` 插槽）与小字、状态、向下的箭头。
- 给了 `actions` 插槽时，里面的开关、“更多”排在按钮右边、不归按钮管，箭头挪到名字后面。
- 名字与小字放不下时截断，全文在悬停里；状态不截断。
- 展开的内容没有左右内边距，由调用方给（`--space-6` 与行对齐）。

## 交互

点按钮发 `toggle`；开没开由调用方记着，所以一组里同时开一个还是几个由调用方定。回车、空格同点击。收着时内容不在页面里，收起的动画走完才卸下。

## 数据

```ts
type Props = {
    /** 名字；必填。 */
    title: string;
    /** 小字；缺省没有。 */
    description?: string | null;
    /** 开没开；受控，必填。 */
    open: boolean;
    /** 行尾的状态；缺省没有。 */
    status?: {tone: "ok" | "warning" | "error"; text: string} | null;
    /** 加在按钮上的属性，给调用方放自己的 `data-*`；缺省没有。 */
    toggleAttrs?: Record<string, string>;
};

type Emits = {
    (event: "toggle"): void;
};

type Slots = {
    default(): unknown;
    leading?(): unknown;
    badge?(): unknown;
    actions?(): unknown;
};
```

不声明的属性落到根节点（`data-settings-disclosure`）。按钮的 `aria-expanded` 是开没开；状态是 `data-settings-disclosure-status`，带 `data-tone`，按钮的 `aria-describedby` 指向它。

## 状态

悬停铺一层很淡的底；箭头转半圈（`--motion-move`）。状态的圆点按 `tone` 取成功、警告、危险色，字色不变。
