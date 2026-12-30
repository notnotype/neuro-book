---
标签: [state:local, state:inject]
标题: 右侧单书伴读岛
验证入口: RadarDashboard
---

# RadarBookDossier

右侧单书伴读岛：承载作品档案（含曾用名、书龄、入 V 起始章、作者层级与日均节律）、单书 30 日名次/主指标双轨走势（支持叠画 1 本同站参照书虚线）、未深采原位引导与真实目录锁章缺口预演、以及已采章节的「整章全段吸顶脉冲条 → 前/高亮锚点/后三段原文上下文（折叠剥离作话）→ 高赞 Top10 + 高回复待辨争议（`replyCount >= 3`）双桶脱敏热评与章评/书评切换」，底部提供零竞品污染立项开书与带预览 Agent 深析出口。

## 布局

根容器填满所在 `Splitter` 副栏、叠层抽屉或窄屏单页（`h-full w-full flex flex-col`），由单一内部滚动容器承载主体内容，底部固定克制生态动作条：
- 顶部一行：平台、当前名次与荣誉、星标、收起或关闭键（窄屏在行首多一个返回键）；其下按需出现不在当前筛选结果、停用源只读两种提醒条。
- 档案区：宋体书名与曾用名、作者与题材、节律、核心指标格、简介（超过三行收起）、标签，星标后出现关注理由输入框。
- 走势区由 `RadarDossierTrajectory` 画。
- 中部语料区：未采章节时显示克制引导笺与真实目录预演表；已采章节时顶部提供章节选择与 `Tabs`（`段落脉冲与三段原文` | `本章章评` | `整书书评口碑`），第一页依次是 `RadarPulseSpectrum`（吸顶）、`RadarParaContext` 与 `RadarCommentCard` 列表，无段评平台自适应切换客观说明条而不留空脉冲架。
- 底部生态出口：`＋ 以此赛道立项开书`、`交由 Agent 深析此书/赛道` 与 `更多研读动作` 菜单（内含按需 StyleLab 语料导出预演及 P2 预留槽位，彻底移除常驻大块 JSONL 代码框）。

## 交互

- 换书时立即清掉上一本的档案并显示加载态；读取失败在岛内显示原因与「重试」。段落编号从第 1 段起；只有一期快照时更新天数显示 `—`。
- 在吸顶脉冲条上点击任意已观测段落或聚焦后按左右方向键（`ArrowLeft` / `ArrowRight`）逐段移动锚点，实时更新下方前/中/后三段纯文本上下文与双桶热评；超过 120 段的长章默认展示区间峰值聚合柱，点击任意区间即可放大局部 `±30` 段真实明细。
- 按章盖楼平台（如晋江）在三段原文下方直接自动聚焦渲染本章章评，无需额外切换页签。
- 点击「作者有话说」折叠条由 `Collapsible` 平滑展开或收起剥离后的作话文本。
- 未深采或仅采部分章节的作品均可展开 `RadarSamplingPanel` 先预演真实目录、如实标出纯请假条与未购 VIP 锁章缺口，确认后原位展示采样进度与真实 `AbortSignal` 取消动作。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarBookDossierProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
    /** 窄屏 (< 640px) 单栏双页模式下显示「← 返回榜单列表」；默认 false。 */
    showBackButton?: boolean;
    /** 中宽 (640..1039px) 右侧叠层抽屉模式下显示关闭抽屉按钮；默认 false。 */
    inDrawer?: boolean;
}

interface RadarBookDossierEmits {
    /** 用户点击窄屏返回列表按钮。 */
    (event: "back"): void;
    /** 用户点击收起副栏或关闭抽屉。 */
    (event: "close"): void;
}
```

无 slots、无 expose；未声明 attrs 落到根 `<aside>`。

## 状态

- 选中锚点段采用暖稿面底色与 `1px` `--border-accent` 细线（严禁左侧粗装饰色条）。

## 不支持

- 不在伴读岛常驻展示 `StyleLab JSONL` 代码块。
- 不跨章借段拼接章首前段或章末后段，不将写评时已读章数分布包装成“弃坑率”。

## 隐藏通道理由

- `state:local`：持有盯盘备注输入草稿、补采面板与简介的展开状态，以及滚动容器 DOM 引用。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
