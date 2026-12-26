---
验证入口: EditorGroup
标签: [state:local, state:inject]
别名: ["查找", "替换", "查找框", "Find", "Replace"]
---

# MarkdownFindBar

章内查找与替换（[`workbench/editor.md`](../../../../../../../../docs/specs/workbench/editor.md)）：稿面右上角的一条，盖在正文上，不推它。`MarkdownControl` 的句柄方法 `find` 打开它；找的文字、命中与当前是哪一处在 `@notnotype/nb-markdown/editor` 的插件状态里，命中画在正文上，当前那一处更重。

## 数据

```ts
type Props = {
    editor: Editor | null;
    /** 正文的滚动容器。 */
    scroller: HTMLElement | null;
    readonly: boolean;
};

type Emits = {
    /** 焦点从查找框出去了，`to` 是去的元素，去了页面根为 null。 */
    leave: [to: Element | null];
};

type Expose = {
    /** 打开并聚焦；开着时把焦点放回来。`withReplace` 连替换那一行一起展开。 */
    show(withReplace: boolean): Promise<void>;
    /** 收起；`back` 时焦点回正文，选中正看着的那一处。 */
    hide(back: boolean): void;
    step(by: 1 | -1): void;
    open: Ref<boolean>;
};
```

## 交互

- 打开时正文里选着一行以内的字就找它；否则留着上次找的文字并全选。第一处从光标往后数。
- 边打字边找，不区分大小写；`Aa` 开关打开后区分。右边写“第几处 / 共几处”，找不到时写“没有找到”。
- 查找框里回车到下一处，Shift+回车到上一处，到头接着另一端；箭头按钮相同。焦点一直留在查找框。命中不在视野里（或被查找框盖着）时滚过去，光标跟着放到那里，收着的提示块因此展开。
- 替换那一行由左边的箭头展开，只读时没有。替换框里回车换当前这一处并移到下一处，Ctrl+Alt+回车或“全部替换”换掉全部，写出换了几处。换上的字沿用原来的格式。全部替换是一次撤销。
- 换过以后在查找框里按 Ctrl+Z，撤的是正文里的替换，一次撤一步；撤完再按什么也不做，两个输入框里的字都留着。又在输入框里打了字，Ctrl+Z 才归输入框。
- Esc 与关闭按钮收起，焦点回正文，选中正看着的那一处。组字中的回车与 Esc 归输入法。
- 换到别的文档时收起。

`state:local`：是否开着、查找与替换的文字、大小写开关，跟着控件走。`state:inject`：经 `usePluginText` 取本插件的文字。
