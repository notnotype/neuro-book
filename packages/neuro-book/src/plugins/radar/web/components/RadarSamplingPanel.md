---
标签: [state:inject]
标题: 单书章节采样与锁章缺口预演面板
验证入口: RadarDashboard
---

# RadarSamplingPanel

单书伴读岛原位章节与读者互动采样面板：同时服务于「未深采作品的首次引导卡片」与「已采部分章节作品的缺章补采面板」。先预演真实章节目录、自动标出纯感言/请假条跳过与未授权 VIP 锁章缺口（绝不跳锁章冒充前 3 章），空计划或目录读取失败时停用免费确认并写明原因，采样期间绑定逐章进度与真实 `AbortSignal` 取消通道，并在结束后呈现逐章跳过摘要。

## 布局

根容器为单块面板卡片：上方为可选引导标题与说明（`compact=false` 时显示）、以及上次采样的实采/跳过结果通知条（跳过原因译成人话并去重）；中部在「实时采样进度与取消」「真实目录预演清单与双通道确认按钮」「初始触发按钮与自定义区间输入」三种互斥工作态之间原地切换。

## 交互

- 点击「采样前 3 个可读叙事章」请求真实目录预演；目录读取出错或可读免费章为 `0` 时禁用「确认采样可读免费章」并在同一面板给出登录专用 Chrome 提示。
- 检测到锁章缺口时，用户可点击「打开扫榜专用 Chrome 登录」后点击「使用已登录 CDP 采样」（自动以 `includeVip: true` 重新预演确切可读章 ID 后提交）。
- 采样进行中点击「取消采样」向服务端任务传播真实中止信号，收口前防止并发重入。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarSamplingPanelProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
    /** 当前作品所属数据源插件是否处于启用态。 */
    platformActive: boolean;
    /** 当前作品唯一标识（用于匹配按书归属的采样跳过提示）。 */
    workUid: string;
    /** 已采部分章节作品的紧凑补采模式（省略未深采引导标题）；默认 false。 */
    compact?: boolean;
}
```

无自定义 emits、无 slots、无 expose；未声明 attrs 落到根 `<div>`。

## 状态

- 采样中（`role="status" aria-busy="true"`）、目录读取错误或锁章缺口（`role="alert"`）与采样跳过汇总（`role="status"`）均在面板内稳定槽位呈现。
- 按钮加载与禁用态过渡沿用 `nb-ui` `Button` 令牌（`--motion-fast` / `--ease-layout`）。

## 不支持

- 不在空计划时隐式回退默认 1–3 章扩大采样范围。
- 不绕过未购 VIP 锁章将后续章节改标为前 3 章。

## 隐藏通道理由

- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
