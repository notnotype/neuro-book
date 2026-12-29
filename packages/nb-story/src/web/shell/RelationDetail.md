---
标签: ["state:inject", "io:read", "state:local"]
---

# 关系详情

人物卡“关系”页签里展开的一行（docs/specs/story/viewer.md 输出 10）：列出两个对象之间的身份连接、全部说法（经带图标单行筛选条 `FilterBar` 按全部 / 关系 / 态度 / 其他筛选，开启 `hide-empty`，0 条类别不出现、超出收进“更多”）、一起出场的情节以及互相知道的事。每块默认先列 6 条，可原地展开全部。

## 数据

```ts
defineProps<{
    /** 主对象 id。必填。 */
    entity: string;
    /** 关联对象 id。必填。 */
    other: string;
}>();
```

没有 emits、slots、expose。

## 隐藏通道理由

- `state:inject`：经 `useBook()` 在点击情节时跳往情节页并定位。
- `io:read`：按 `entity` 与 `other` 查询 `entity.relation`。
- `state:local`：持有说法类别筛选（`family`）以及说法/情节是否展开全部的状态。
