---
标签: [state:inject]
---

# MagazineFeedLayout

默认首页版面（贡献点 `cosmos.feed-layouts` 里的 `cosmos.feed-layout.magazine`）：

- “全部”频道：头版双拼（左 60% 焦点卡，右 40% 3D 词卡与脉络速览）加下方三栏（1260px 以下双栏、860px 以下单栏）期刊流。没有长文或简报可做焦点时不排双拼，词卡占满整行放在最上面。
- 其它频道：三栏/双栏期刊流；词卡频道是一张占满整行的练习卡。

卡片被“少看”时淡出缩小，其余卡片滑到新位置。

## 数据

入参与事件是公开合同 `FeedLayoutProps`、`FeedLayoutEmits`（`shared/contracts.ts`），第三方布局用同一套。

## 隐藏通道理由

`state:inject`：读翻译端口。
