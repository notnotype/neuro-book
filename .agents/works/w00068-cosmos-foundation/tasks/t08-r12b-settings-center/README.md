---
schema: nbook.task/v2
taskId: t08-r12b-settings-center
status: planned
updated: 2026-12-18
---

# 落地 R12-B 主浮岛全幅设置工作区（渠道/B站扫码/X/QQ/RSS增删/模型/值守）与头图优化

## 目标与范围

按 R12 定案将隐蔽小抽屉升级为 R12-B 主浮岛全幅设置工作区，提供显眼设置入口、4平台大舞台（B站扫码首屏直达与RSS网页增删）、模型/值守/画像全分组并优化首页头图裁切，刷新 4600

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-18 已完成 R12-B「主浮岛全幅设置工作区」全栈落地并合入本地 `master`（`6d9b2c681`），刷新 `4600` 实机预览服务。

### 交付内容
- **显眼设置入口**：左导航浮岛左下角新增带 Tooltip 与状态点的「设置」按钮（`CosmosNavRail.vue`），顶栏居中灵动岛右侧同步新增松烟绿「设置」快捷入口（`CosmosMasthead.vue`），右上角「N 条内容」胶囊点击亦直达设置中心→渠道与数据源页。
- **主浮岛原地切入全幅设置工作区（零遮罩弹窗）**：
  - 左导航浮岛（20px 真圆角）原地切换为 244px「设置子导航岛」，顶部固定「← 返回今日头版」胶囊返回键，4 个设置分组带垂直滑动柔和纸墨胶囊指示激活态（0 `border-left`），底部附本机密钥库状态卡与昼夜快捷切换；
  - 右侧主大浮岛（22px 真圆角）原地切换为 `max-width: 960px` 全幅设置工作区（`SettingsWorkspace.vue` + 4 个分组组件与并列 `.md` 契约 + 中英 locales）：
    - **渠道与数据源（默认进入）**：顶部 4 平台大胶囊（B 站 WBI 默认首屏自动生成离线 SVG 二维码并每 2s 轮询 / X 加密凭据提交即清永不回显与熔断护栏 / QQ LLBot 本机回环与脱敏群增删启停 / RSS & RSSHub 宽幅试采订阅与双列卡片启停/探活/采集/删除）；
    - **模型与加密密钥**：后端 `cosmos.agent` 新增 `GET/PUT /api/cosmos.agent/model` 与 `POST /api/cosmos.agent/model/clear-key`（附 Bun 真实端到端测试），前端支持默认模型配置、快捷预设与加密 API Key 管理（永不回显明文）；
    - **值守与邮件告警**：直连 `cosmos.watchdog` 规则增删启停/巡检与 SMTP 邮件告警保存/探测/测试发信；
    - **偏好画像与外观**：直连 `memory/PROFILE.md` 在线编辑器、每日词卡入口、「重跑两段开箱引导」按钮与昼夜纸墨双色卡切换（补齐暗夜模式 `--control-surface`）。
- **首页头图裁切修复**：`HeroFeature.vue` 封面改为温润纸底 `aspect-[16/9]` 画框配 `object-contain object-center`，避免少数派等带字横幅封面顶部文字被裁切。

### 验证证据
- `bun run governance:check`：0 failures / 0 warnings；`bun run docs:check`：0 failures / 0 warnings；
- `bun run --cwd packages/cosmos typecheck`：0 errors；`bun run --cwd packages/cosmos build`：server + web 成功；
- `bun run test:affected --package cosmos --with-consumers --package scripts`：全部通过（cosmos Bun 130 pass + Vitest 35 pass + scripts 264 pass，共 429 pass / 0 fail）；
- Playwright 实机浏览器（`1440×900` & `1180×800`）逐页实测与读图核验：0 console/page/网络错误、0px 水平溢出、0 非对称边框、0 `<hr>`、双浮岛 20px/22px 真圆角完好。

## 下一步

无，任务结项。
