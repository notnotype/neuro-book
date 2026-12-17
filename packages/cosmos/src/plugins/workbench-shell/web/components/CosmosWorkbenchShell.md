---
标签: [state:local, state:inject, env:portal]
---

# CosmosWorkbenchShell

Cosmos 工作台外壳（悬浮画框双岛 × 居中灵动岛）：10px 温润亚麻灰（昼）/ 暗夜黑（夜）外框包裹左导航浮岛（20px 全圆角）与右主画廊浮岛（22px 全圆角），两岛之间留 10px 呼吸缝隙与柔和居中胶囊拖拽把手。左栏收起态锁死 56px 不可拖拽，展开态默认 228px 且可在 196–320px 间平滑拖拽并记住宽度；主画廊去掉满宽顶栏，改为居中悬浮灵动药丸控制岛，并配齐 92vw 精读弹层、伴读 / 研究 Bot / 渠道三个 20px 圆角悬浮侧滑抽屉、开箱弹窗与底部通知。状态与动作全部来自 `Workbench`，本组件只做摆放和转发。

## 数据

```ts
interface Props {
    workbench: Workbench;
    layouts: ReadonlyArray<FeedLayoutRegistration>;
}
```

根元素带 `data-cosmos-workbench-shell`；主画廊浮岛带 `data-cosmos-stage`，滚动容器带 `data-cosmos-scroller`。

## 隐藏通道理由

- `state:local`：侧栏展开与宽度、滚动状态只属于这个窗口的外壳。
- `state:inject`：读翻译端口。
- `env:portal`：侧滑浮岛面板、精读弹窗与通知传送到 `body`。
