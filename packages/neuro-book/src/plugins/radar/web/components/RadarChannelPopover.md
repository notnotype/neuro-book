---
标签: [state:inject]
标题: 采集与通道四态浮层
验证入口: RadarDashboard
---

# RadarChannelPopover

扫榜顶栏右侧的轻量「采集与通道状态」管理浮层，将实时浏览器/登录/已购权限拆分为四种独立诊断状态，并与当前浏览历史切片的采集来源（Mode A/B/C）明确区分；提供受控直连快扫、扫榜专用 Chrome 登录、可恢复失败项单点重试及 Mode C 两步预览导入入口。

## 布局

触发器为顶栏右侧紧凑状态胶囊（圆点状态灯 + 简短通道文字）。弹出面板宽 `360px`（窄屏按视口自适应收窄），自上而下分为：实时四态诊断与当前切片来源对照区、操作动作组（至多一个 `primary` 主按钮）、以及当前平台各榜单最近批次明细列表（超出高度内部纵向滚动）。

## 交互

- 点击胶囊展开或收起 `Popover`；展开时宿主拉取最新 `status` 诊断。
- 检测到外部未确认 CDP 调试端口时提供「确认复用该浏览器实例」动作。
- 对 `app-only-skipped`（原生 App 强签名专属）与 `platform-chapter-centric`（按章盖楼无段评）仅显示客观边界原因，不渲染无效重试按钮；仅存在可恢复失败/部分成功项时才出现「仅重试可恢复失败项」。
- 点击「导入 / 粘贴快照 (Mode C)…」关闭本浮层并打开两步预览导入浮窗；Escape 关闭后焦点归还触发胶囊。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarChannelPopoverProps {
    /** 看板控制器（受控只读状态与采集动作回调）。 */
    controller: RadarDashboardController;
}
```

无自定义 emits、无 slots、无 expose；未声明 attrs 落到 `Popover` 面板。

## 状态

- 四态胶囊圆点与面板标题分别映射：`CDP 未连接`（中性）、`浏览器已连接 · 登录与权限待核验`（未知态显式保留，不误判为未登录）、`浏览器已连接 · 站点未登录`（warning）、`站点已登录 · 无该章已购权限`（info）、`浏览器已连接 · 站点已登录且具备阅读权限`（success）；命中人机验证时显示 warning 提示。当前切片来源按真实锁定切片的 `sliceModes` 分列（Mode A / B / C 或多通道混合），各榜单独立呈现其最后成功日期。
- 浮层开合过渡复用 `Popover` 的 `.nb-ui-popover-motion`（`--motion-fast` / `--ease-layout`），按钮加载态原地切换 spinner 不改变外框尺寸。

## 不支持

- 不在打开浮层时静默发起外网采集或自动拉起 Chrome 进程。
- 不对平台天然不开放的接口显示重试按钮。

## 隐藏通道理由

- `state:inject`：通过 `useRadarText()` 读取宿主翻译端口的中英文词条。
