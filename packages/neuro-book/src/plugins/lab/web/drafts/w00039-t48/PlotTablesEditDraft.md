---
标签: [state:local]
别名: ["剧情总览表就地轻编辑静态稿"]
---

# PlotTablesEditDraft

w00039 t48 第 1 轮静态稿：三张全书总览表（伏笔账本、谁知道什么、待定与约束）。伏笔账本统一“节点即计划”口径、等高对齐，并在行尾支持锚定 Popover 新增节点；谁知道什么矩阵支持点击格子浮出 Popover 修改知情状态与时机；待定与约束保持两段式极简清单。

## 数据

```ts
type Props = {
    table?: "ledger" | "secrets" | "decisions";
    openTarget?: string;
};
```

## 隐藏通道理由

- `state:local`：筛选切换与就地编辑浮层演示状态。
