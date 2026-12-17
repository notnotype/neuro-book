---
标签: ["state:local"]
---

# MosaicFeedLayout

Cosmos 内置默认首页布局（`cosmos.feed-layout.mosaic`），通过多态卡片渲染器注册表呈现跨列头条便签卡（`headline_note`）、深度文章卡（`deep_article`）与互动微应用简报卡（`interactive_brief`）。严守 R6 拍板：主瀑布流内绝不包含「定制新板块/召唤专属 Bot」卡片。

## 布局

- 顶部为紧凑信号快筛条（全部 / 异动预警 / 重点关注 / 安全简报）；
- 主体采用响应式多列网格（窄屏单列，桌面 3 列），`headline_note` 在宽屏下跨 2 列突出头条；
- 空态显示温和纸墨占位与一键加载示例数据的入口。

## 交互

- 点击筛选项即时过滤可见卡片（按钮组，当前项 `aria-pressed`）；
- 点击任一卡片，或在卡片上按 Enter 或空格，发出 `select(item)` 事件，由工作台壳层打开 R6-A 精读弹层。

## 数据

```ts
export interface Props {
    items: ReadonlyArray<FeedCardItem>;
    selectedId?: string | null;
}
```

- **emits**：`select(item: FeedCardItem)`、`requestSample()`（空态下点击载入示例数据时发出）。
- **slots / expose / attrs**：无 slots，无 expose，不透传额外 attrs。

## 状态

- 列表非空时按多态卡片样式渲染；列表为空或筛选后无匹配项时渲染空态提示。

## 不支持

- 不支持卡片拖拽排序，也不在信息流中挂载 `<iframe>` 沙箱（仅在精读弹层按需挂载）。
