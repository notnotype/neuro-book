---
标签: [state:inject, env:portal, env:global]
别名: ["书籍信息", "书籍设计", "Book Info"]
---

# BookInfoDialog

点标题栏书名打开的书籍信息窗口（[书架与作品](../../../../../../../docs/specs/workbench/bookshelf.md) 的“书籍信息窗口”）：nb-ui [`ModalDialog`](../../../../../../nb-ui/src/components/feedback/ModalDialog.md)，860×636，居中，挡住页面。里面是 [`BookInfoPanel`](BookInfoPanel.md)，随开合挂载、卸载。状态与“先问再走”都在 `../book-info.ts`，这里只接外框的事件。

## 动效

- 打开是“抽书”（`../book-pull.ts`）：书从标题栏的书名处飞到中间，放大成封面，翻开露出窗口。减弱动效时与找不到书名按钮时直接出现。
- 关闭不倒放，整扇窗往书名处缩小（`ModalDialog` 的 `originTarget`）。正播着就关：先落定，再从原处缩回。

## 交互

- Esc 一次退一层：护栏、二级页、窗口。点遮罩与右上角的叉都是请求关闭，有没保存的改动先问。
- 双击书名只当点了一下：第二下落在按钮上时由标题栏忽略，落在刚铺开的遮罩上时这里忽略（离上一次按下不到 400 毫秒、按在同一处）。
- 有没保存的改动时关页面，浏览器会问。

## 数据

```ts
type Props = {
    model: BookInfo;
    openSettingsFile: () => void;
    openProject: () => void;
    backToShelf: () => void;
    readSettings: () => Promise<string | null>;
};
```

## 隐藏通道理由

- `state:inject`：经 `useProjectsText()` 取宿主注入的翻译端口，文字在 `nbook.projects` 的 `bookInfo.*`。
- `env:portal`、`env:global`：来自 `ModalDialog`；另在窗口上听 `beforeunload`（没保存时让浏览器问）与 `pointerdown`（认双击）。
