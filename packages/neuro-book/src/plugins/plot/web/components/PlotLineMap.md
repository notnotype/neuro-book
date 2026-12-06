---
标签: [state:local, state:inject, io:read]
别名: ["剧情线导图", "Plot Line Map"]
---

# PlotLineMap

内容导图里的一条剧情线。接收 `id`、`name`、`binder: BinderMap` 与可替换的 `reads: CanonReads`；展开后经公开 `changes` 读取此线的活动剧情变更，一页 100 条。只根据 `change.lines`、章节安放与正文讲述画“剧情线 → 章节 → 剧情变更”，无章节的变更直接挂在线下。章节按活页夹顺序，其余保留服务顺序。`open(target)` 事件交页面导航。

## 状态与交互

默认折叠，展开按钮与名称都可切换，显示 `aria-expanded`。首次展开显示读取状态；失败显示重试；空态写“还没有关联的剧情变更”；有下一页时显示“再显示”。收起不继续读取。展开内容即时切换，不做高度动效，理由同 ContentMapTree；按钮颜色沿用基础组件动效。

## 隐藏通道理由

读取接口由页面注入，生命周期和作品隔离沿用 CanonReads。翻译经已注入的剧情消息目录。
