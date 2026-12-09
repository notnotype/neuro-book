---
标签: [state:local, state:inject, env:portal]
别名: ["条目属性静态稿"]
---

# PropertiesDraftDialog

w00039 t51 第 1 轮静态稿：条目页的“条目属性”对话框，合并原来的“移动到……”（`MoveDialog`）与“添加模块”（`AddComponentDialog`）。版式照新建条目对话框（`NewEntryDialog`）：左栏种类、出场与可收起的“在设定里的位置”（分组、马甲、上级），右栏模块清单；窄时（对话框宽度 560 以下）换成“基本”“模块”两页。模块清单是 `ChecklistDraft`（`ComponentChecklist` 的副本）：已有的模块也能取消勾选，行尾写“已有”“将添加”“将去掉”“去掉过”；页脚状态行一行汇总这次会改什么，没有改动时“保存”不可用。

只是草稿：勾选能点，保存不写入；种类输入、分组、选择器能填但不联动。定稿后改回产品组件，这份删掉。

## 数据

```ts
type Props = {
    kind?: string;                    // 打开时的种类，缺省“人物”
    adding?: readonly string[];       // 打开时已经勾上的（演示用）
    removing?: readonly string[];     // 打开时已经取消勾选的已有模块（演示用）
    changedKind?: string;             // 打开时种类已经改成的值（演示用）
    tab?: "basic" | "modules";        // 窄时先看哪一页
};
```

没有 emits、插槽与 expose。

## 隐藏通道理由

- `state:local`：稿里的勾选与填写。
- `state:inject`：canon 的翻译端口（勾选列表的组名、搜索框）。
- `env:portal`：nb-ui `ModalDialog` 传送到 `body`。
