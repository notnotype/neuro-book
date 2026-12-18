---
标签: [state:local, state:inject, env:portal]
---

# CosmosWorkbenchShell

Cosmos 工作台外壳（悬浮画框双岛 × 居中灵动岛 × R12-B 主浮岛全幅设置工作区）：10px 温润亚麻灰（昼）/ 暗夜黑（夜）外框包裹左导航浮岛（20px 全圆角）与右主画廊浮岛（22px 全圆角），两岛之间留 10px 呼吸缝隙与柔和居中胶囊拖拽把手。

- **今日头版模式**：左栏收起态锁死 56px 不可拖拽，展开态默认 228px 且可在 196–320px 间平滑拖拽并记住宽度；主画廊去掉满宽顶栏，改为居中悬浮灵动药丸控制岛（右侧含直观「设置」快捷入口），并配齐 92vw 精读弹层、伴读 / 研究 Bot 两个 20px 圆角悬浮侧滑抽屉、开箱弹窗与底部通知。
- **全幅设置工作区模式（R12-B）**：点击左下角「设置」、顶栏灵动岛「设置」或右上角状态胶囊后，不弹暗色遮罩弹窗；左导航浮岛原地展开为 244px「设置子导航岛」（带「← 返回今日头版」胶囊返回键与 4 组滑动纸墨胶囊），右侧主大浮岛原地切换为居中全幅设置工作区（默认直达渠道与数据源 → B 站扫码舞台）。返回今日头版时恢复之前的侧栏收展状态与记忆宽度。

状态与动作全部来自 `Workbench`，本组件只做摆放和转发。

## 数据

```ts
interface Props {
    workbench: Workbench;
    layouts: ReadonlyArray<FeedLayoutRegistration>;
}
```

slots：无；expose：无；attrs：透传至根 `<div>`。根元素带 `data-cosmos-workbench-shell` 与 `data-view-mode`；主画廊浮岛带 `data-cosmos-stage`，滚动容器带 `data-cosmos-scroller`。

## 隐藏通道理由

- `state:local`：侧栏展开与宽度、滚动状态只属于这个窗口的外壳。
- `state:inject`：读翻译端口。
- `env:portal`：侧滑浮岛面板、精读弹窗与通知传送到 `body`。
