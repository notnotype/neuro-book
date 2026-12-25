---
验证入口: EditorGroup
标签: [state:local, state:inject]
别名: ["编辑器区", "Editor Area"]
---

# EditorHost

编辑器区级的东西（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md)、[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 的“边界与兼容”）：无布局，工作台挂一次。承载关闭询问、把标签的拖动交给工作台的手势，并看焦点有没有离开编辑器区。编辑组本身（标签条、提示条、键位）在 [`EditorGroup`](EditorGroup.md)，每块编辑组面板一个。

## 数据

```ts
type Props = {
    /** 编辑器区控制器：组与标签、文档、关闭询问。 */
    area: EditorArea;
    /** 页面标签的来源（输出 33）：拖影的文字要用；缺省 null。 */
    pages?: EditorPageSource | null;
    /** 多行标签（设置 `nbook.editor/wrapTabs`，输出 54）：变了标签条的分区就变了，进行中的拖动取消；缺省 false。 */
    wrapTabs?: boolean;
    /** 挂上时交出标签的拖动（`web/tab-drag.ts`），卸载时交 null。不给时标签不起拖；缺省 null。 */
    attachTabDrag?: ((drag: EditorTabDrag | null) => void) | null;
};
```

无 emits、slots、expose。

## 交互

关闭询问是 nb-ui `AlertDialog`（`[data-editor-close-dialog]`）：标题带文件名，按钮依次是取消（默认焦点）、不保存（第三个出口 `[data-alert-alternate]`）、保存（确认 `[data-alert-confirm]`）；这个视图存不成（`saveable === false`）时没有“保存”，“不保存”顶上确认的位置。Escape 等于取消（`AlertDialog` 发 `cancel`），点遮罩不关。选“保存”后保存期间还能输入，保存完有新输入时再问一次。同一文件还在别的标签里时不问，只有这个视图自己的未裁决输入要问（不保存只丢这份输入）。

桌面窗口关闭时的询问（输出 66）是另一个 `AlertDialog` `[data-editor-window-close-dialog]`，由 `area.windowDialog` 驱动：列出至多 5 个文件（保存失败的按失败码写原因，冲突的写明要到那份文档上处理）与“另有 N 个”，按钮依次是取消（默认焦点）、不保存（`[data-alert-alternate]`）、全部保存（`[data-alert-confirm]`），有写不出或冲突的文档时没有“全部保存”，“不保存”顶上确认的位置；全部保存后仍有失败时换成失败说明：一个挡页面的 `ModalDialog`（同样带 `[data-editor-window-close-dialog]`），只有“知道了” `[data-editor-window-close-cancel]`，因为 `AlertDialog` 总带取消与确认两颗按钮。Escape 等于取消，点遮罩不关。它与关标签的询问不会同时开着。

焦点：`document` 的 `focusin` 落在编辑组之外（资源管理器、标题栏）时告诉控制器用户离开了（`focusLeft`），撤销还在等控件就绪的焦点交接。控件重挂时焦点暂时落到页面根，页面根不触发 `focusin`，不算离开。

查找让位：焦点在编辑组之外的对话框里，或在标了 `data-own-find` 的地方（节拍画布）时，记下 `area.findElsewhere`，命令“查找”“替换”随之不可用，Ctrl+F 归那里自己处理。命令面板（`data-workbench-palette`）例外：焦点进了面板时沿用打开之前的结果，在正文里打开面板能搜到“查找”“替换”，在设置窗口里打开就没有。编辑组里的焦点总归正文，浮动窗口里的编辑组也是。

先敲的字：控制器说正文还没读出来、要替它收字时（`area.early`，`../early-typing.ts`），焦点放进看不见的输入框 `[data-editor-early-typing]`；正文到了由控制器写进光标处，并把焦点交给控件。它不在 Tab 序里，有读屏名称。焦点已经在编辑组之外的输入框、对话框或菜单里时不抢；文件还在查、还在建时作者去页面上别的输入框打字，标签照样打开、焦点留在那边。连着打开两个文件时两次敲的字各归各的，焦点到后点的那个。最后没打开成时焦点还给原来的地方。

## 隐藏通道理由

- `state:local`：拖动的适配对象只在挂载期间存在，经属性交给工作台，不进控制器。
- `state:inject`：经 `useText()` 取宿主注入的翻译端口，询问的文字、拖影的文字在本插件的目录（命名空间 `nbook.editor`，`../../locales/`）；语言随端口切换，不重新挂载。
