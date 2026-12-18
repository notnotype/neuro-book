---
标签: [state:local]
别名: ["拍时间栏", "Beat Time Field"]
---

# StoryBeatNetTimeField

编辑一拍窗口里的时间栏（`docs/specs/plot/beat-editor.md` 输出 8）：列出这一拍已有的时间说法，下方输入框实时解析中文时间表达为 `nb-time` 候选（种类、参照对象、间隔），并在提交前预览“加上以后”的时间范围与时间/先后冲突；读不出的整句回车存为原话。

## 布局

- 竖排堆叠：已有说法列表（每条一行：种类、读法、原话、可选开始/结束切换、删除按钮）、当前算出的时间结果行（含冲突警示）、实时解析输入框与下拉候选框。
- 内容过长时单行截断，跟随父窗口宽度伸缩，无横向溢出。

## 交互

- 输入框打字触发 `parse(text)` 列出候选，第一种为默认候选，`↑`/`↓` 切换，`Enter` 或点击候选发出 `add`；无候选时回车存原话。
- 相对时间（之后/之前）可切换参照那一拍的“开始 / 结束”。
- 输入框内有字时按 `Esc` 仅清空输入框并拦截冒泡，不关父窗口；空框时 `Esc` 放行给父窗口。
- 只读模式下禁用输入、切换与删除按钮。

## 数据

```ts
export interface Props {
    rows: readonly TimeRow[];
    result: TimeResult;
    parse: (text: string) => readonly TimeCandidate[];
    preview: (statement: BeatTime) => TimePreview;
    initialText?: string;
    readonly?: boolean;
}
export interface Emits {
    add: [statement: BeatTime];
    remove: [index: number];
    edge: [index: number, edge: "start" | "end"];
}
```

- slots：无。
- expose：`focus(): void`（把键盘焦点移至输入框）。
- attrs：不透传（单根节点按 Vue 默认透传）。

## 状态

- 默认、无时间、时间打架/先后冲突（警示色 `--status-warning`）、只读。
- 候选区出现与消失使用 `opacity` 与 `transform` 过渡（`--motion-fast`、`--ease-layout`）；减弱动效下无位移与渐隐动画。

## 不支持

- 不直接写入世界或触发撤销栈，写入均由宿主经事件发出。
