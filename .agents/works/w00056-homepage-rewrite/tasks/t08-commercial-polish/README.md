---
schema: nbook.task/v2
taskId: t08-commercial-polish
status: active
updated: 2026-12-02
---

# 首页商业级精修（Step 1 + Step 2）：信任边界、无障碍、移动端与节奏收敛

## 目标与范围

依据第 34 轮双路商业站深度审查（`CommercialSiteReviewer` 子代理 + 外部 `@review` 强模型，报告归档于 `.local/agent/works/w00056-homepage-rewrite/tasks/t06-product-homepage/reports/r34-commercial-audit/`），在 `.worktree/w00056-t06-drafts`（分支 `w00056-t06/drafts`）中完成商业官网上线前草稿内可立即收口的 **Step 1 + Step 2**：

- **Step 1（正确性、信任边界、无障碍与移动端硬伤清零）**：
  1. 事实与版本口径：`site-links.ts` 对齐 `0.19.2` canary 现状与平台要求（Windows x64 Setup/portable、macOS Apple Silicon 预览 DMG、CLI 需 Bun ≥1.4.4），补齐 `https://account.neurobook.net/privacy`、`/terms` 与安装指南入口；
  2. 信任与合规文案：`ShowcaseSovereignty.vue` 修正“稿子永远留在你的硬盘”绝对表述（明示纯本地 Markdown 存储，启用云模型时按需发往用户自选服务商）、对齐 26 厂商图标与兼容口径并加注商标免责；`ShowcaseTwoTrees.vue` 将「概念预览 · 双树界面开发中」提至标题旁，并修复手动换签后首卡正文硬编码错配 Bug；`ShowcaseAgent.vue` 显式标明「预设示例演示，不调用在线模型」且说明审批按模式与规则生效，用户手动印章态不再被微滚撤销；
  3. 首屏 0ms 清晰与转化：`HomepageSanctum.vue` 解除首屏主标题、说明与 CTA 的 2.56s 模糊延迟（0ms 实色可读可点），次 CTA 改为直接触发工作台体验（GitHub 留在顶栏与页脚）；
  4. 无障碍与焦点边界：隐藏吸顶导航、未入场三幕层与底部圆点加 `inert` 杜绝不可见 Tab 停点；`HomepageDesk.vue` `dismissOverlays()` 收敛至工作台宿主，不再向全局 `document` 派发 `Escape` 或 `blur()` 误伤外部元素；`DeskPlaybill.vue` 与 `ShowcasePlugins.vue` 补完整键盘导览语义；
  5. 移动端与剪贴板/深链：390×844 移动端吸顶栏补「获取」与可展开章节目录，修复 `ShowcaseAgent.vue` 窄屏标题顶距与火漆印右缘裁切；`ArtifactFinale.vue` 仅在 `clipboard.writeText` resolve 后报成功（失败自动选中并提示手动复制 + `role="status"`），补齐隐私/条款/平台说明并提升页脚低对比小字可读性；顶栏章节跳转同步 URL `#hash` 并支持初始化按 hash 定位。
- **Step 2（节奏收敛、死重剥离与精简 FAQ）**：
  1. 将宽屏总滚程从 20 屏收敛至约 12–13 屏，工作台显式标明示例试写状态与退出提示；
  2. `ShowcaseCanon.vue` 为左页 4 处手绘溯源热区补键盘可聚焦按钮并修窄屏底部滚页文案；
  3. 从 `HomepageSanctum.vue` 默认路径剥离 `r19` 对照静态依赖（移除 382 KB 废图进入默认页面模块图）；
  4. 在 05 与 06 之间补一段极简克制、Apple 级留白折叠式常见问题（迁移、离线免费、BYOK 计费与数据流、账号与开源边界），零破坏全页连续底景且夜/昼/390×844 通透适配。

合同：行为合同未变（仅修改 Lab 首页草稿，不改产品应用行为）。
执行位置：`.worktree/w00056-t06-drafts`（分支 `w00056-t06/drafts`）。
授权来源：开发者 2026-12-02 在会话里批准开 Task 并立即实施 Step 1 + Step 2。

## 当前状态

2026-12-02 已在 `.worktree/w00056-t06-drafts`（分支 `w00056-t06/drafts`）完成全部 Step 1 + Step 2 精修并通过所有门禁验证：
- 真实浏览器交互与视觉验收（1440×900 夜/昼、390×844）：首屏 0ms 清晰（`opacity: 1`、`blur: none`）、未显吸顶栏与隐藏三幕层均加 `inert`、滚动离案后工作台 `dismissOverlays()` 对外部弹窗和 `document` 均为 `0` 次 `Escape` 泄漏且不失焦、`ShowcaseTwoTrees` 换签正文匹配、03 印章手动状态不被微滚撤销且移动端无裁切、`ShowcaseCanon` 4 处手绘溯源支持键盘聚焦按钮、`ShowcasePlugins` / `DeskPlaybill` 支持完整方向键/Home/End、`ArtifactFinale` 剪贴板拒绝时诚实回退手动复制 + `role="status"`、`ShowcaseFaq` 折叠问答 0px 溢出、桌面总滚程自 20 屏收敛至 `13.18` 屏（`11834px`）；
- 严格 `lab:shot`：`ShowcaseFaq`、`ShowcaseTwoTrees`、`ShowcaseAgent`、`ArtifactFinale` 全部 16 组场景 `溢出 0px / 越界 0 / 光晕被裁 0 / 问题 0` 全绿；`HomepageSanctum` 全部 4 组 `溢出 0px / 越界 0 / 问题 0`（3 处工作台内 3D 缩略按钮的 1.1px 既有光晕提示）；
- 自动化与类型门禁：`bun test` 34 pass / 0 fail（719 expect）、`vitest` Lab fixtures 11 pass / 0 fail、`NODE_OPTIONS="--max-old-space-size=4096" bun run typecheck`（`tsc` + `vue-tsc` web & browser-test）0 errors；
- 主工作区 `docs:check` 与 `governance:check` 均为 0 failures / 0 warnings。

## 下一步

在 `w00056-t06/drafts` 原子提交本轮草稿精修，随后按开发者确认的节奏推进 [t09](../t09-standalone-site-and-launch/README.md)（独立静态官网构建包与 `neurobook.net` 生产发布）。
