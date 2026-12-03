---
标签: [state:local]
别名: ["故事侧栏合一静态稿"]
---

# StorySidebarDraft

w00039 t48 第 1 轮静态稿：对比侧栏的两种组织方式。`unified` 把活动栏的「设定」与「剧情」合并为单一「故事」侧栏，顶部 4 行纯文字总览入口（故事编排、伏笔账本、谁知道什么、待定与约束），下方统一档案树（默认展开人物与剧情线，默认折叠伏笔与其他分类）；`split` 保留双侧栏分工，供第 1 轮评审板并排对照。

## 数据

```ts
type Props = {
    mode?: "unified" | "split"; // 缺省 unified
    activeNav?: string;         // 缺省 outline
};
```

## 隐藏通道理由

- `state:local`：侧栏选中项、分组折叠与双栏切换仅用于草稿演示。
