---
标签: [state:inject, env:timer]
别名: ["拆粗纲的运行页"]
验证入口: WorkflowRunPage
---

# SplitRunArtifact

运行页上“粗纲拆成节拍”的产物：拆的是哪一章、拆出几条、用了多久，下面列出那几条。合同见 [`plot.split`](../../../../../../../../docs/specs/plot/split.md) 输出 1；由剧情插件经 `WorkflowRunsUi.contribute` 放进去。

正在拆时跟着模型写的字列；拆完以后从服务端读（`read`），写完收掉也读得到。用时只算到拆好，等作者打开那一章的时间不算。

## 数据

```ts
type Props = {
    handle: WorkflowRunHandle;
    chapterName: (chapter: string) => string | null;
    read: (run: string) => Promise<readonly string[] | null>;
};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
- `env:timer`：经 `useSecondClock` 每秒走一格。
