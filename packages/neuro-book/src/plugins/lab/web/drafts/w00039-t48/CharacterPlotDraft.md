---
标签: [state:local, state:inject]
别名: ["人物页剧情收拢静态稿"]
---

# CharacterPlotDraft

w00039 t48 第 1 轮静态稿：人物页的剧情分页收拢方案。合并原「关系」与「态度」为单一共轨对齐的「关系」页；删掉「知道什么」页下方重复的裸字段表并加入就地浮层改知情；合并「经历」与「情节」并加入「+ 补前史」；同时提供「目标收进人物首页」与「目标独立分页」两个对照场景。

## 数据

```ts
type Props = {
    initialTab?: "person" | "relations" | "knowing" | "goals" | "timeline";
    goalsPlace?: "inline" | "tab";
    openKnowingId?: string;
};
```

## 隐藏通道理由

- `state:local`：分页切换、筛选与知情编辑浮层演示状态。
- `state:inject`：canon 的翻译端口与人物立绘样本图。
