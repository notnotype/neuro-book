---
标签: ["state:inject", "io:read", "state:local"]
---

# 主区记录宽表

人物卡“记录”页签点“在主区打开”后的宽表格视图（docs/specs/story/viewer.md 输出 10）：与抽屉人物卡共用切层头（默认“他知道的”，右上轻入口钻入“关于他的”并支持一键返回归还焦点）、6 项知情态单行筛选条（`FilterBar`，开启 `hide-empty`，0 条不现、超出收进“更多”）、按字搜索以及次要说法折叠开关，多出“怎么知道的”一列。

## 数据

```ts
defineProps<{
    /** 对象 id。必填。 */
    entity: string;
}>();
```

没有 emits、slots、expose。

## 隐藏通道理由

- `state:inject`：经 `useBook()` 返回原页面、读取阅读位置，并与抽屉人物卡共用 `useShowMinorRecords()` 的次要说法折叠状态。
- `io:read`：按 `entity`、当前层与筛选条件分页查询 `entity.knowledge` / `entity.statements` 以及各知情态条数。
- `state:local`：持有当前记录层（`kind`）、知情态筛选（`state`）与搜索词（`text`）。
