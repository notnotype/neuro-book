---
标签: [state:inject]
别名: ["列表元素", "Element Dialog"]
---

# ElementDialog

给列表字段加一项、改一项（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 的列表；[`canon.revisions`](../../../../../../../../docs/specs/canon/revisions.md) 输出 25 的 `listAdd` 与元素子字段的 `set`）。以条目为键的列表（例如“知情”指向知识点）先选这一行指向的条目，别的列表填这一项的名字；子字段按声明用 `FieldInput` 画。受控：各值由宿主给，改了发新值；确认后宿主发一次改几处。

## 布局与交互

nb-ui 的 `FloatingWindow`（中号，不挡页面，填的时候可以对照条目页），一列：

- 以条目为键的列表：“指向的条目”（`EntryPicker`）；改一项时不能换。别的列表：“名字”输入框。
- 每个子字段一行：显示名、`FieldInput`。语义档子字段在改一项时只读，写当前的文字与“在剧情里记一句来改”。
- 有两个意图可选时，底部一个“改设定 / 剧情里变了”。
- “保存”发 `confirm`；取消、Escape 在没有未保存的改动时发 `update:open(false)`（保存中不发），有（`dirty`）时先问“放弃没保存的修改？”，选“放弃”才发；点窗口外面不关。失败的原因写在窗口里。
- 同一项再点编辑时宿主调 `raise()` 把开着的窗口提到最上，不开第二个；换去改另一项之前宿主调 `confirmDiscard()`，有没保存的改动时先问“放弃没保存的修改？”，答“放弃”才换内容。

## 数据

```ts
type ElementDialogProps = {
    open: boolean;
    title: string;
    /** 以条目为键的列表。 */
    keyed: boolean;
    /** 改一项（不是加一项）。 */
    editing: boolean;
    keyValue: string | null;
    keyName?: string;
    keyResults: EntryResults;
    label: string;
    fields: readonly ElementField[];
    /** 各子字段填的值，按子字段 id；编码同 `FieldInput`。 */
    values: Readonly<Record<string, unknown>>;
    /** 引用子字段当前值的名字，按子字段 id。 */
    refNames?: Readonly<Record<string, string>>;
    /** 引用子字段的查找结果（同一时间只有正在查的那个字段用它）。 */
    refResults: EntryResults;
    intents: readonly EditIntent[];
    intent: EditIntent;
    /** 有没有没保存的改动（宿主比出来）；为真时关窗先问。 */
    dirty: boolean;
    saving?: boolean;
    error?: string;
};

type ElementDialogEmits = {
    (event: "update:open", value: boolean): void;
    (event: "update:keyValue", value: string | null): void;
    (event: "search-key", query: string): void;
    (event: "update:label", value: string): void;
    (event: "update:value", field: string, value: unknown): void;
    (event: "search-ref", field: string, query: string): void;
    (event: "update:intent", value: EditIntent): void;
    (event: "confirm"): void;
};
```

`expose`：`raise()`，把窗口提到最上；`confirmDiscard(): Promise<boolean>`，换项前问一句（同 `FloatingWindow`）。

## 不支持

- 在窗口里记语义档子字段的一句：改一项时语义档只读，去条目页记一句（或交给 Agent）。

## 隐藏通道理由

`state:inject`：经 canon 的翻译端口取文字。
