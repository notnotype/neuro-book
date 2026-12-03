---
标签: [state:local]
别名: ["故事编排静态稿"]
---

# StoryOutlineDraft

w00039 t48 第 1 轮静态稿：「故事编排」主视图。纸面节拍大纲（无卡片边框与左色条，等高共轨对齐），移除全局「在看第 N 章」快照选择器，改为正文流内的「已写至第 N 章」分界线；支持「按章」「按剧情线（含跨度间隔折断行）」切换，以及按需展开的「未排章」灵感池（行尾支持一步排入前史或指定章节）。

## 数据

```ts
type Props = {
    initialView?: "chapter" | "line";
    initialLine?: string;
    unscheduledOpen?: boolean;
    narrow?: boolean;
};
```

## 隐藏通道理由

- `state:local`：视角切换、筛选、未排章池展开与演示排入状态。
