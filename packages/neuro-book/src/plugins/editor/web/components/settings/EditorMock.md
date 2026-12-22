---
标签: [state:local, state:inject]
别名: ["编辑器示意图", "Editor Mock"]
---

# EditorMock

“写作与编辑”页最上面的小编辑器：标签、路径行、工具栏、几段正文按当前设置摆。能直接在图上改，但每一处在下面的行里都有对应的控件，所以整张图对读屏隐藏、不进键盘的顺序。

## 交互

- 点标签换一行还是多行，点路径行把它收起（`toggle`）。
- 工具栏拖起来时露出三个能放的位置，离哪个近哪个亮，松手发 `place`；移动不到 4px 不算拖，被系统打断时不改。
- 悬停一块时图下写点它会怎样；停用时不响应指针。

## 数据

```ts
type Props = {
    preview: boolean; wrap: boolean; crumbs: boolean; toolbar: boolean;
    placement: "full" | "merged" | "bottom";
    disabled: boolean;
    /** 下面哪一行正被指着：图里对应的一块描一圈。 */
    glow: "tabs" | "crumbs" | "toolbar" | null;
};
type Emits = {toggle: [part: "tabs" | "crumbs"]; place: [placement: "full" | "merged" | "bottom"]};
```

根带 `data-editor-mock`，`data-toolbar` 是工具栏的位置或 `off`；能点能拖的三块带 `data-mock-part`。

## 隐藏通道理由

- `state:local`：正悬停的一块与拖着的位置，松手就丢。
- `state:inject`：经 `useEditorText()` 取宿主注入的翻译端口，文字在 `nbook.editor` 的 `settingsPages.nbook.editor.mock.*`。
