---
标签: ["state:inject", "io:read", "state:local"]
---

# 人物卡关系页签

人物卡的“关系”页签（docs/specs/story/viewer.md 输出 10、29）：上方展示这个人与关系最多的对象的小图（`MiniGraph`），下方按关系类别（人物、组织、物品、地点、其他）以带图标单行筛选条（`FilterBar`，开启 `hide-empty`，条数为 0 且未选中的类别自动隐藏、超出收进“更多”）分组列出联系对象。首次取到数据时自动停在有内容的第一类；点击任意一行展开 `RelationDetail`。

## 数据

```ts
defineProps<{
    /** 对象 id。必填。 */
    entity: string;
}>();
```

没有 emits、slots、expose。

## 隐藏通道理由

- `state:inject`：经 `useBook()` 读取当前视角并在点击小图或对象名时切换人物卡。
- `io:read`：按 `entity` 与当前视角取 `graph.relations` 与 `entity.relations`。
- `state:local`：持有当前筛选类别（`group`）与当前展开的一行（`open`）。
