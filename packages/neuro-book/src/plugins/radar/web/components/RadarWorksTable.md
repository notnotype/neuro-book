---
标签: [state:local, state:inject]
标题: 声明驱动榜单明细表
验证入口: RadarDashboard
---

# RadarWorksTable

主岛下半区的服务端复合筛选、稳定游标分页与 100% 声明驱动榜单明细表：将「比较窗涨跌读数 + 56px 行内迷你走势线」上下合并为单列省宽，默认至多展示 2 个核心指标列与 1 个 `derivedRatio` 安全派生密度列（其余收进 `列显示 (+N)` 浮层），并在 `< 640px` 窄容器下自动切换为零横向溢出的双行目录卡片。

## 布局

根容器占满主岛剩余高度（`flex-1 min-h-0 flex flex-col`）：
- 顶部复合筛选栏：`★ 盯盘池 (N)` 切换、已保存筛选预设弹出层、字数分段（`全部 | ≤30万新锐 | 30–100万成长期 | ≥100万长线`）、连载状态下拉、`仅已采样章` 开关、现书名/曾用名/作者搜索框、命中计数与 `列显示 (+N)` 选择器。
- 主滚动区（唯一纵向滚动所有者）：桌面宽下渲染粘性表头与等节奏数据行；`compact=true`（容器宽 `< 640px`）下切换为无横向滚动条的双行紧凑条目。
- 底部栏：勾选作品时浮现「黄金三章并排对照」动作条（2–4 本同站作品可开启对照），最下沿为服务端稳定游标翻页条。

## 交互

- 点击作品名（或整行主按钮）在伴读岛打开单书档案；每本书的主按钮带 `data-work-row-btn="<workUid>"`，供窄屏从案卷页返回时精确恢复滚动偏移与键盘焦点。
- 点击行首 `★` 切换个人盯盘池星标（本地轻量写入，不静默联网深采）；勾选复选框将作品加入 2–4 本同站黄金三章对照候选（跨站勾选即时给出不可混排提示）。
- 点击可排序列头切换服务端 `NULLS LAST` 稳定排序；在 `列显示 (+N)` 浮层勾选任意扩展指标或派生列即时投影重取当前页。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarWorksTableProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
    /** 容器宽度 < 640px 时启用零横向溢出紧凑双行列表；默认 false。 */
    compact?: boolean;
}
```

无自定义 emits、无 slots。`expose` 公开 `{ getScrollTop(): number; setScrollTop(top: number): void; focusWorkRow(workUid: string): void }` 供宿主在窄屏双页返回时原位恢复滚动位置与焦点。未声明 attrs 落到根 `<div>`。

## 状态

- 行悬停与当前选中态使用柔和稿面底色（`--bg-hover` / `--accent-bg`），不使用左侧装饰粗色条；底色与颜色变化走 `--motion-fast` 与 `--ease-layout`。
- 多榜去重合并总览（`isMergedOverview === true`）下名次格显式标注来源子榜短名与该榜名次，绝不展示无来源裸 `#1`；跨月或跨周重置榜单自动区分周期重置徽标。
- Day-1 单快照（`trendAvailable === false`）自动收起「周期涨跌 · 走势」列，不显示 `0%` 假涨跌或平直伪折线；走势线遇缺采日期自动分段断开。
- 今日 `partial` 切片缺主热度但昨日有有效值时，主指标格显示 `—` 并分离注明 `最后有效热度：MM-DD 数值`，不冒充今日热度。

## 不支持

- 不在前端对小样本做假分页或假排序；全部过滤与排序均由服务端全集切片执行。
- 不允许跨平台异口径作品进入同一次黄金三章并排对照。

## 隐藏通道理由

- `state:local`：持有已保存筛选气泡、列选择器气泡、新预设名称输入草稿与滚动容器 DOM 引用。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
