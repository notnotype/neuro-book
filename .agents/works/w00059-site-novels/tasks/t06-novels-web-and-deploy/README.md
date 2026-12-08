---
schema: nbook.task/v2
taskId: t06-novels-web-and-deploy
status: active
updated: 2026-12-08
---

# 小说站前端实现（nb-site-novels-web）、条款更新、容器压测与上线部署

## 目标与范围

实现 @notnotype/nb-site-novels-web、同步更新 nb-site-web 法律条款与注销留存政策、扩展镜像构建与三 Host smoke、在生产等价容器下验证容量与导入上限并完成 Nginx/证书与上线切换

合同：[`site.novels`](../../../../../docs/specs/site/novels.md)、[`site.novels-comments`](../../../../../docs/specs/site/novels-comments.md) 与 [`site.operations`](../../../../../docs/specs/site/operations.md)（输出 13–15、验收 7）。

## 当前状态

2026-12-08 已在隔离工作区 `.worktree/w00059-site-novels`（分支 `feat/w00059-site-novels`，最新提交 `8de1e9e619`）完成 `t06` 上线前全部代码实现、Option A 静态稿全量还原与真 Chromium 视觉审计闭环、容器构建与压测，以及独立 Claude Sonnet 实现审查与全部 3 项阻断 + 14 项重要问题闭环，现按授权边界**暂停在生产上线/合入 `master` 之前**，等待开发者审批与追认。

### 实现分支提交栈（`feat/w00059-site-novels`，`232ea0a721..8de1e9e619`）

1. `a3dd5bcb58` — `t06` Slice 0：补齐合同与后端接口缺口。
2. `1010656610` — `t06` Slices A–C：实现 `@notnotype/nb-site-novels-web`（书库、作品详情、卷轴/单页/对开阅读器与居中/左齐章扉、段评抽屉、创作工作台、导入与版本历史弹窗、站内治理页）。
3. `be56249289` — `t06` Slice D：`nb-site-web` 管理员 OAuth 客户端页新增 `firstPartySessionIntrospect` 开关与关闭前确认弹窗。
4. `1ac8959748` — `t06` Slice D（独立条款提交）：`terms.md` / `privacy.md` 与 `deploy/env.example` 升版至 `2026-12-07`。
5. `52b0bc334d` — `t06` Slice D：`nb-site-server` 镜像打入 `novels-web`、校对双份 `legal-manifest.json` 逐字节一致、三 Host `smoke:image` 与独立 `deploy/nginx/nb-site-novels.conf` 等部署模板。
6. `d6339860e9` — `t06` Slice D：真 Chromium 1440px/390px 明暗视觉与 CSP 自检后的工具栏网格收口及非 JSON 200 失败关闭处理。
7. `3ad5c72c12` — `t06` Slice E：修复独立实现审查 Blocker 1（`api.ts` 错误体按 `NovelsErrorBody` 解析并导出显式 `NovelsApiClient`）、Blocker 2（`StudioWorkPage.vue` 单飞串行草稿保存排空队列、编辑序号防清脏、`AbortController` 切章防竞态与同章防覆写）及 14 项重要问题（含 `deploy/README.md` 注销脚本列名校对与 `smoke:image` 备份快照核验）。
8. `53ab8c8d3d` — `t06` Slice E（独立条款提交）：修复独立实现审查 Blocker 3，`privacy.md` 对齐真实 Cookie 名（`__Host-nbnovels.session_token`、`__Host-nbnovels.oidc_bind`、`__Host-nbnovels.unlisted`）、有效期、软删除留存口径与浏览器本地存储偏好字段。
9. `8de1e9e619` — `t06` Option A：按定稿 Lab R1–R3 静态稿全量还原 `@notnotype/nb-site-novels-web` 并清零未定义旧 CSS 变量；修复真 Chromium 视觉审计检出的 6 项缺陷（对开分页截断、工作台设置 3 列可见性折行、`xl` 弹窗垂直死区、390px 顶栏撞车、紧凑封面标题裁切、移动端段末内联评论徽章掉行）并通过全量复拍与 3-Host 镜像验收。

### 验证与证据

- 设计计划与计划审查：[`plan.md`](plan.md)、[`evidences/design-review-sonnet.txt`](evidences/design-review-sonnet.txt)。
- 独立实现审查（Claude Sonnet）：[`evidences/impl-review-sonnet.txt`](evidences/impl-review-sonnet.txt)（3 项阻断 + 14 项重要问题已全部于 `3ad5c72c12`、`53ab8c8d3d` 修复并通过回归测试）。
- 1 vCPU / `768m` / `--read-only` 容器容量与在线备份压测：[`evidences/container-capacity-stress.txt`](evidences/container-capacity-stress.txt)（空载 `39.25MiB`，100 并发读 `100/100` / `91.9ms` / 峰值 `52.22MiB`，在线备份 `309.7ms` / `52.1MiB`，`OOMKilled=false`，优雅停机 `168.1ms`）。
- Option A 静态稿还原与真 Chromium 视觉验收：[`evidences/visual-audit-option-a.txt`](evidences/visual-audit-option-a.txt)（1440px 明/暗与 390px 移动端零水平溢出、零 console/CSP 报错、Fraunces 加载正常、阅读器 409 底部状态轨与设置页 38px 分享槽均 0px 位移）。
- 最新一轮本地验证（`8de1e9e619`）：
  - `nb-site-novels-web`：`bun run typecheck` 通过；`bun test` 8 pass / 0 fail；`bun run test:dom` 5 pass / 0 fail；`bun run build` 零 Vite 警告，入口 `index-CW26q0Zl.js` gzip `15.30 kB`、`AppShell-B4OfRfxS.js` gzip `77.15 kB`（均 `<= 90 KB` 预算）。
  - `nb-site-server`：`bun run typecheck` 通过；`bun test src/architecture.test.ts --timeout 30000` 18 pass / 0 fail；`NB_SITE_RELEASE=1 bun run build:image && bun run smoke:image` 通过（镜像 `67fdc0273e4c`，含三 Host、CSP、容器在线备份落盘校验、锁冲突与优雅退出）。
  - 仓库架构检查：`bun test tests/architecture.test.ts --timeout 30000` 3 pass / 0 fail。

## 下一步

等待开发者确认 [`pending-confirmations.md`](../../pending-confirmations.md) 全部待决项并明确授权后，再执行：
1. 确认条款版本日期及是否随本次一并合入 `master`（或暂缓条款提交）；
2. 合并 `feat/w00059-site-novels` 到 `master` 并推送远端；
3. 在生产 VPS 执行两步 OAuth 引导、签发证书、挂入 `nb-site-novels.conf` 与 `stream-map.conf` 并完成上线验收，随后将 `t06` 标记 `done` 并更新相关 Spec 为 `implemented`。
