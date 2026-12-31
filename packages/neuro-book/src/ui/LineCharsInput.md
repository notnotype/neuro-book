# LineCharsInput

“正文每行几个字”的输入：减、数字框、加，建在 nb-ui 的 `NumberInput` 上。标签栏“正文标记”弹层与“写作与编辑”设置页共用。行为见 [`docs/specs/workbench/editor.md`](../../../../docs/specs/workbench/editor.md) 输出 52。

```ts
type Props = {
    value: LineChars | null;   // 20–60 或 "full"；null 是没设过
    unsetText?: string;        // 没设过时框里空着写的字
    fullText: string;          // 铺满时框里写的字
    disabled?: boolean;
    id?: string; label?: string; labelledby?: string; describedby?: string;
};
type Emits = {(event: "update", value: LineChars): void};
```

- 减、加与上下键每次一个字；从 60 加一是铺满，从铺满减一是 60。
- 直接打字：打到合法的数就发出；范围外的数在回车或焦点离开时收进范围（小于 20 按 20，大于 60 按铺满）；清空则丢掉这次输入。
- 没设过时按加、减从 35 起。
- 只收值、发值，不读写设置。

隐藏通道：无。
