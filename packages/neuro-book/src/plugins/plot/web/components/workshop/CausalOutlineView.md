---
标签: [state:local, state:inject]
别名: ["因果大纲", "Causal Outline"]
---

# CausalOutlineView

故事编排页“因果梳理”的大纲视图（[`plot/author-ui.md`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 9）：把拍按前因缩进成树，用键盘就能接着往下编排。每条拍只占一个主行，挂在它第一个可见的前因下面；别的前因写成副行“另源于……”。

## 布局与交互

- 顶部一行是快捷键提示；下面是列表，一行一拍，缩进表示因果层次。没有可见前因的拍是根，按传入的先后排。
- 每行依次是：状态点（未接因是虚线圈，早于前因是警告色实点，否则按首条剧情线是否主线着色）、安放位置、拍的正文（单行截断）；右侧是倒置标记（每个倒置的前因一个）、“接后果”与“编辑”两个按钮。选中的行有底色。
- 点行发 `select`；点倒置标记发 `fix-inversion`；点“编辑”发 `edit`；点副行发 `select`（选那个前因）。
- 焦点在行上时（只在 `canWrite` 时生效）：`Enter` 在这一拍下方开“同级新拍”的行内表单，`Tab` 开“后果”，`Shift+Tab` 开“补前因”。补前因时先选已有的拍或“新拍”。
- 行内表单打开后焦点进输入框；提交或取消、`Escape` 后表单收起，焦点回到那一行。正文只有空白时提交不做任何事。

## 数据

```ts
type InlineDraft = {
    kind: "sibling" | "effect" | "cause";
    /** 表单挂在哪一拍下面。 */
    anchorId: string;
    primaryCause: string | null;
};

type CausalOutlineViewProps = {
    /** 要显示的拍；必填。 */
    beats: readonly WorkshopBeat[];
    /** 补前因时可选的全部拍；必填。 */
    allBeats: readonly WorkshopBeat[];
    /** 按 id 取拍，副行写前因的名字用；必填。 */
    allBeatsById: ReadonlyMap<string, WorkshopBeat>;
    plotLinesById: ReadonlyMap<string, PlotLineSummary>;
    /** 章 id 到序号（从 1 起）；必填。 */
    chapters: ChapterIndex;
    /** 受控：选中的拍；必填，可为 null。 */
    selectedId: string | null;
    /** 为 false 时快捷键不生效，两个按钮禁用；必填。 */
    canWrite: boolean;
    /** 不能写的原因，作禁用按钮的提示；能写时是空串；必填。 */
    blockedReason: string;
    /** 页面要求打开的行内表单；组件自己打开的优先。必填，可为 null。 */
    externalDraft: InlineDraft | null;
};

type CausalOutlineViewEmits = {
    (event: "select", id: string): void;
    (event: "edit", beat: WorkshopBeat, anchor: HTMLElement | null): void;
    /** 提交“同级新拍”。 */
    (event: "create-sibling", anchor: WorkshopBeat, primaryCause: string | null, text: string): void;
    /** 提交“后果”。 */
    (event: "create-effect", anchor: WorkshopBeat, text: string): void;
    /** 补前因时选了已有的拍。 */
    (event: "add-cause-link", anchor: WorkshopBeat, causeId: string): void;
    /** 补前因时新写了一拍。 */
    (event: "create-cause-beat", anchor: WorkshopBeat, text: string): void;
    (event: "fix-inversion", beat: WorkshopBeat, causeId: string, anchor: HTMLElement | null): void;
    /** 表单收起时（提交或取消），页面据此清掉 externalDraft。 */
    (event: "clear-external-draft"): void;
};
```

没有插槽、没有 expose；`attrs` 落在根上。组件不写数据：事件交给页面处理。

## 状态

没有拍时只有快捷键提示与一句空状态。不能写时见上面 `canWrite`。

## 注意事项

打开表单后按 `[data-outline-inline-input]` 在整个文档里找输入框：同一页放两个这个组件时，焦点会落到第一个。
