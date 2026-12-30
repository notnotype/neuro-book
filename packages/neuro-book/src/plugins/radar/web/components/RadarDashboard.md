---
标签: [state:local, state:inject, env:global]
标题: 扫榜采风融合看板
别名: ["扫榜看板", "观风志", "Rank Radar Dashboard"]
---

# RadarDashboard

AI 扫榜系统（`nbook.radar`）统一数据驱动融合看板根视图：以甲席「观风志」清爽器物排版为主骨架，融合丙席同屏异动/迷你走势/三段原文上下文与乙席单行事实题记/高回复待辨争议评/按需 StyleLab 摘要预览；完全由后端 `RadarSourceDescriptor`、`RadarBoardDescriptor` 与 `MetricDescriptor` 驱动，零平台硬编码，并基于看板根容器自身宽度执行三档防挤压响应式布局。

## 布局

根容器填满宿主编辑页、独立全屏叠层或 Component Lab 画布（`h-full w-full flex flex-col overflow-hidden`）：挂在编辑区标签页时（`overlayMode = false`）底色统一消费与正文一致的洁净纸面 `--panel-surface`，刊头下方以发丝线分隔，主表与伴读栏靠可折叠发丝线平铺分栏，避免浮岛套浮岛与白标签下灰底断层；作为无作品书架全屏叠层挂载时（`overlayMode = true`）铺在案台底 `--bg-main` 上，主岛与伴读岛各自以 `--bg-panel` 圆角纸岛浮起，四周与中缝为 `--shell-gap`。通过 `ResizeObserver` 监听自身容器宽度（而非浏览器整窗宽度）：
1. **宽容器双栏态（`≥ 1040px`）**：顶栏刊头通栏；下方主岛（`RadarBoardBar` → 双联画布 → 复合筛选榜单表）与右侧单书伴读岛经 `@notnotype/nb-layout/vue` 可折叠 `Splitter` 左右并排；收起伴读岛后，展开入口在 `RadarBoardBar` 行尾。
2. **中宽防四栏挤压抽屉态（`640px .. 1039px`）**：当工作台同时打开左文件树与右 Agent 对话栏使看板变窄时，主岛保持 100% 宽度，单书伴读岛平滑转为看板容器内的右侧叠层滑出抽屉，杜绝四栏挤压主表书名。
3. **窄屏双页导航态（`< 640px`，覆盖 `600px` 与 `390×844`）**：自动切换为「榜单列表 ↔ 单书案卷」单栏双页，列表切换为零横向溢出双行条目；从案卷点击返回时原位恢复列表纵向滚动偏移与触发行键盘焦点。

## 交互

- 首开零切片时居中呈现冷启动引导笺（一键采集公开榜或手动导入；只是打开看板不会建库，也不会拉起浏览器）。
- 当前平台还没有任何榜单时显示该平台专属空态，主按钮采集该平台公开榜，次按钮手动导入；不显示成“筛选无匹配”。
- 采集进行中在刊头下方显示进度条与「取消」，取消后按已写入的数据刷新。
- 切换平台、榜单、历史快照日期、筛选排序、选书与段落脉冲均通过 `controller` 锁定同一批 `DashboardSliceContext.sliceIds`。
- 叠层抽屉态下按 Escape 或点击半透明遮罩关闭伴读抽屉。

## 数据

```ts
import type {Ref} from "vue";
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarDashboardProps {
    /** 看板状态与远程查询控制器的响应式引用；必填。 */
    controller: Ref<RadarDashboardController>;
    /** 书架无作品全屏叠层模式下显示「返回书架」按钮；默认 false。 */
    showBackToShelf?: boolean;
    /** 作为无作品书架态整页叠层挂载；默认 false。 */
    overlayMode?: boolean;
    /** `overlayMode` 为 true 时控制叠层开闭并通知 `NotificationStack` 让位；默认 true。 */
    overlayOpen?: boolean;
}
```

无自定义 emits、无 slots、无 expose；未声明 attrs 落到根 `<div>`。

## 状态

- 四态完整覆盖：页面级加载态（`role="status" aria-busy="true"`）、页面级失败重试态（`role="alert"`）、零快照冷启动/停用源无历史空态、以及有数据浏览态。
- `Splitter` 折叠过渡消费 `--motion-move` 与 `--ease-layout`；中宽右侧叠层抽屉进出消费 `transform` `--motion-move` 与 `--ease-layout`。

## 不支持

- 不在看板内硬编码任何特定网文平台的专属指标列名或单位换算。
- 不常驻展示工程契约 JSON 按钮、四象限气泡图或右栏大块 StyleLab 代码框。

## 隐藏通道理由

- `state:local`：持有根容器 `ResizeObserver` 实测宽度及窄屏列表页滚动偏移缓存，卸载时自动断开观察器。
- `state:inject`：通过 `useRadarText()` 读取当前语言词条，并在 `overlayMode` 全屏叠层模式下调用 `useOpenOverlay` 登记浮层让位。
- `env:global`：中宽叠层抽屉（`640px .. 1039px`）展开期间向 `window` 注册 `Escape` 按键监听以支持键盘任意位置收起抽屉，抽屉关闭或组件卸载时立即解除监听。
