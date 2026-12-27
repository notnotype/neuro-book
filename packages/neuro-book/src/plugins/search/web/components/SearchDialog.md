---
标签: [state:inject, env:portal, env:global]
别名: ["全书查找浮窗", "Ctrl+Shift+F 浮窗", "Book Search Dialog"]
---

# SearchDialog

`Ctrl+Shift+F` 居中双栏光学毛玻璃大浮窗（[`docs/specs/search/search.md`](../../../../../../../docs/specs/search/search.md)）：以 nb-ui [`ModalDialog`](../../../../../../nb-ui/src/components/feedback/ModalDialog.md) 承载唯一单层光学毛玻璃外壳，内部无损挂载 [`SearchPanel`](SearchPanel.md)（`mode="modal"`），关闭与重开完整保留会话原位记忆，点击「在侧边展开对照页」可一键切入 `nb-layout` 侧边编辑组。

## 布局

外框宽度 `min(1120px, calc(100cqw - 32px))`、高度 `min(800px, calc(100cqh - 32px))`，启用 `flush`、`showHeader=false`、`showFooter=false`，关闭三段式头尾条，由 `SearchPanel` 统一管理内部纸墨分层与单层滚动权。

## 数据

```ts
interface Props {
    controller: SearchController;
}
```

无 emits、slots 与 `expose` API；未声明 attrs 透传到 `ModalDialog`。

## 状态

由 `controller.open` 受控打开与收起；`dirty` 显式绑定为 `false`（关闭浮窗始终保留当前会话记忆，不丢失作者输入）。

## 隐藏通道理由

- `state:inject`：经 `useSearchText()` 读取可访问对话框标题。
- `env:portal`、`env:global`：来自底层 `ModalDialog`（传送到宿主或 `body`，打开期间管理焦点循环与 `Escape` 关闭）。
