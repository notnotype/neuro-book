---
标签: ["state:local"]
---

# CosmosWorkbenchShell

Cosmos Vue 3 工作台根壳组件：整合默认收起的极窄左侧导航轨、顶栏 Watchdog 活体值守胶囊、可插拔首页信息流布局切换（消费 `cosmos.feed-layouts` 贡献注册表）、昼/夜纸墨主题切换、宿主连接态指示与 R6-A 精读弹层。

## 布局

- 最左导航轨默认收起（56px），点击展开按钮平滑切至 216px；
- 右侧主工作区由固定顶栏（56px）与可滚动主内容区组成；
- 主内容区按当前激活的 `FeedLayoutRegistration` 渲染首页信息流，点击卡片时挂载 `<CosmosDetailSheet>`；
- `390×844` 窄屏下左轨保持收起、顶栏控件自动精简不引发水平滚动。

## 交互

- 切换左轨展开/收起；
- 切换昼/夜纸墨外观，发出 `toggleAppearance` 由宿主同步到 `nb-ui` 主题层；
- 切换示例/空态模式，发出 `changeMode`；
- 切换已注册的首页布局，打开/关闭 R6-A 精读弹层；
- 左轨三个视图：情报流（渲染当前布局）、简报库（只显示带安全 HTML 简报的条目，仍走当前布局）、信源状态（列出 Watchdog 各通道，不渲染布局）；当前视图带 `aria-current="page"`；
- 精读弹层只记条目 id，条目由 `items` 派生：切到空态后弹层自动关闭。

## 数据

```ts
export interface Props {
    layouts: ReadonlyArray<FeedLayoutRegistration>;
    watchdog: WatchdogStatus;
    items: ReadonlyArray<FeedCardItem>;
    mode: "sample" | "empty";
    appearance: "light" | "dark";
    connectionState: "online" | "offline";
}
```

- **emits**：`toggleAppearance()`、`changeMode(mode: "sample" | "empty")`。
- **slots / expose / attrs**：无 slots，无 expose，不透传额外 attrs。

## 状态

- 在线/离线状态同步呈现在顶栏健康指示与 Watchdog 胶囊；支持示例态与空态即时切换。

## 不支持

- Phase 1 不在主壳内嵌入多页路由跳转或 Bot 评论区。
