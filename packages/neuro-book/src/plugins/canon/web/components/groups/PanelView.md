---
标签: [state:inject]
别名: ["面板", "值卡", "Panel View"]
---

# PanelView

数值（`panel`，原叫“面板”）的数据分页（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 14）：一列值卡，每个字段一张；选中一张，旁边是这个字段的流水（来历，用 `OriginList`）。受控：值卡、选中哪张与流水的各行都由宿主给；canon 给面板交的界面 `PanelDataView` 经条目页的 `context` 读数据后交给它。

## 布局与交互

左边一列值卡（显示名、“改过”标记、当前值与单位；列表字段列出各元素），下面是 `add` 插槽（“添加数值”，`PanelAdd`）；右边是“某某的流水”标题、`record` 插槽（记一笔的输入）与流水。容器窄时流水换到值卡下面；视口 390 像素宽时值卡占满一行、流水在下面。标记放不下时单行截断加省略号，全文在悬停提示里。

- 单击值卡（或 Enter、空格）：发 `select`（字段路径）；值卡是一组按钮，选中的那张 `aria-pressed` 为 true，用 Tab 在各张之间移动。
- 带上限的卡（`cap`，成对的数值由宿主合成一张）：值写“值 / 上限”（`data-card-max`，上限弱色、小一号，单位跟在上限后），下面一条 5 像素的进度细条（`data-card-bar`，宽度是比例；比例为 null 时不画）。常态值卡为微凹暖纸底，选中的值卡浮起为亮宣纸面并描强调色边。选中带上限路径的卡时，默认展示本体流水，流水头右端给“上限 + 上限值 ›”切入入口（`data-ledger-switch` / `data-ledger-enter-cap`），点它发 `update:ledgerOn("max")` 钻进上限流水；在上限层时流水头左侧给“← 本体名 / 上限名的流水”返回入口（`data-ledger-switch` / `data-ledger-back`），点它发 `update:ledgerOn("value")` 退回本体流水，右边“改”发 `edit`（上限的路径）。左侧值卡列表始终保持常驻。
- `editing` 时可改的卡里右边有“改”（同 `FieldTable`）：发 `edit`；值的那一行给它留出位置，长的值不钻到按钮底下。不能改的卡没有。
- 流水的“再显示更早的”“重试”“改这一笔”：分别发 `more`、`retry`、`change`。
- 没有字段时写“还没有数值”。

## 数据

```ts
type PanelViewProps = {
    /** 值卡，形状同 `FieldTable` 的行，带上限的多 `bare`（不带单位的值）与 `cap`（`panel-cards.ts`）。 */
    cards: readonly PanelCard[];
    /** 选中的值卡；默认没有，没有时不显示流水。 */
    selected?: string;
    /** 选中的卡带上限时流水看本体还是上限；默认本体（`v-model:ledger-on`）。 */
    ledgerOn?: "value" | "max";
    /** 流水的各行，形状同 `OriginList`；默认空。 */
    ledger?: readonly OriginRow[];
    ledgerRemaining?: number;
    ledgerLoading?: boolean;
    ledgerFailed?: boolean;
    /** 流水读取失败时服务给的说明。 */
    ledgerReason?: string;
    /** 在可改的卡里显示“改”；默认 false。 */
    editing?: boolean;
    /** “改”不可用的原因；默认空。 */
    editReason?: string;
};

type PanelViewEmits = {
    (event: "select", path: string): void;
    (event: "update:ledgerOn", on: "value" | "max"): void;
    (event: "more"): void;
    (event: "retry"): void;
    (event: "change", id: string): void;
    (event: "edit", path: string): void;
};

type PanelViewSlots = {
    /** 流水上面的输入（`PanelDataView` 放 `RecordForm`）。 */
    record?(): unknown;
    /** 值卡下面（`PanelDataView` 放 `PanelAdd`）。 */
    add?(): unknown;
};
```

## 状态

- 默认、空数据：如上。流水的加载中与出错同 `OriginList`。禁用、只读：没有。
- 细条的宽度随值变化时过渡（`--motion-base`、`--ease-layout`），选中卡的边框颜色过渡（`--motion-fast`）；减弱动效时都不过渡。切换本体与上限时流水整段换上，不过渡（同换选中的卡）。

## 隐藏通道理由

`state:inject`：经 `useCanonText()` 取宿主注入的翻译端口（命名空间 `nbook.canon`）。
