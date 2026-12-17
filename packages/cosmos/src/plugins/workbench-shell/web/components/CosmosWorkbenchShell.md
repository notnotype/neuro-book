---
标签: [state:local, state:inject, env:portal]
---

# CosmosWorkbenchShell

Cosmos 工作台外壳：停靠式左栏（收起 56px，展开时推挤主画布）、刊头、首页布局（来自 `cosmos.feed-layouts` 贡献点的第一项）、精读弹层、研究 Bot 与渠道两个侧滑面板、开箱弹窗和底部通知。状态与动作全部来自 `Workbench`，本组件只做摆放和转发。

## 数据

```ts
interface Props {
    workbench: Workbench;
    layouts: ReadonlyArray<FeedLayoutRegistration>;
}
```

根元素带 `data-cosmos-workbench-shell`；主栏带 `data-cosmos-stage`，首页滚动容器带 `data-cosmos-scroller`。

## 隐藏通道理由

- `state:local`：侧栏展开与宽度、滚动阴影只属于这个窗口的外壳。
- `state:inject`：读翻译端口。
- `env:portal`：侧滑面板、弹窗与通知传送到 `body`。
