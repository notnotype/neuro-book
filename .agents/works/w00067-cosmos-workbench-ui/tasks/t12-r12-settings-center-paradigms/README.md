---
schema: nbook.task/v2
taskId: t12-r12-settings-center-paradigms
status: planned
updated: 2026-12-18
---

# R12 统一设置中心 3 方案：大浮岛弹窗 / 主浮岛全幅页 / Bento总览×检视浮岛

## 目标与范围

根治渠道入口隐蔽与窄抽屉挤压问题，推出 3 套统一设置中心原型（B站页内扫码、X加密凭据、QQ LLBot、RSS增删、模型密钥、Watchdog SMTP、偏好外观）供主人拍板落地真实前端

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-18 经开发者于 `nbdev` 审评板（cursor `20261218T041135281Z-79d2e348`）全票拍板定案：
- **交互形态**：`scheme-b-in-island` —— 方案 B「主浮岛全幅设置工作区（In-Island Settings Workspace）」。左导航浮岛原地切换为「设置子导航岛」（顶部固定「← 返回今日头版」胶囊返回键 + 4 组平滑滑动纸墨胶囊激活态），右侧主大浮岛原地切入宽敞居中的全幅设置工作区，不弹遮罩弹窗。
- **渠道与数据源体验**：`channels-ux-approved` —— 顶部 4 平台大胶囊（B 站 WBI 默认首屏直达扫码 / X 加密凭据 / QQ LLBot / RSS 网页增删启停）及左栏/顶栏显眼设置入口达标。
- **落地决策**：`launch-cosmos-settings-now` —— 立即按定案落入 `packages/cosmos` 真实前端（顺修首页头图裁切）、自动合入本地 `master` 并刷新 `4600`。

## 下一步

交由 `w00068-cosmos-foundation` 新建实现 Task 落地 R12-B 主浮岛全幅设置工作区并刷新 4600 预览服务。
