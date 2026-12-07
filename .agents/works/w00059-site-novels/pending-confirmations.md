# 待确认清单（`w00059-site-novels`）

本清单记录自主推进期间按推荐先落地的待开发者追认事项（产品取舍、偏离提案/ADR、新增依赖、审查“成立但接受取舍”、推进顺序内调整）。

| 日期 | Task | 类别 | 决定 | 理由 | 改回代价 | 链接 | 状态 |
|---|---|---|---|---|---|---|---|
| 2026-12-07 | t02 | 公开包 / 发布清单 | 将 `@notnotype/nb-markdown-core` 加入 `scripts/release/packages.ts` 的 `RELEASE_PACKAGES`（公开源码包，AGPL-3.0-only，`version: 0.1.0`），并同步根 `README*.md`、`monorepo-boundaries.md` 与 `releasing.md` 包数；合入时暂不提 `nb-markdown`（`0.3.0`）版本号，待发布时同步提版（先例见 ADR 0052 第 48 行），且追认后需补正式 ADR 补充 ADR 0029 决策 6 | ADR 0066 决策 4 要求 `@notnotype/nb-markdown` 复用 `@notnotype/nb-markdown-core`；而 `nb-markdown` 是已发布的 npm 源码包，`release:check` 禁止其运行时依赖未在 `RELEASE_PACKAGES` 里的工作区包。`docs/adr/` 仅允许 `accepted`/`superseded`，故不在未经开发者确认时自行落 `accepted` ADR | 首发前撤销代价低（改为打包内联或撤销依赖）；发布后包名与版本号不可收回 | `tasks/t02-markdown-core-extract/plan.md` | 待开发者追认 |
| 2026-12-07 | t02 → t04 | 审查取舍 / 公开字数口径 | `t02` 保持 `countWords` 为独立按行扫描器（仅与 `marked/dialects.ts` 共用 `dialect.ts` 正则源，不改行为），并将“公开字数以去批注原稿还是净化后文本为输入”及“词法层不保证批注保密（空/仅换行批注、非方言 HTML 内嵌批注、`<html>` 块内批注）”留给 `t04` 显式收口 | 整体视角审查（Sonnet）指出：`word-count.ts` 改为词法树计数会引入行为变更，超 `t02` 范围；`site/novels.md` 97 行与 101 行同时提到桌面字数口径与由安全公开块树派生，需在 `t04` 计划明确输入 | `t04` 计划阶段即可决定，无已落库数据迁移代价 | `tasks/t02-markdown-core-extract/evidences/design-review-holistic-sonnet.txt` | 待 `t04` 计划明确 / 开发者追认 |
| 2026-12-07 | t03 | 运维 / 版本回退限制 | 相邻版本回退再升级时，上一版账号模块不认识 `identity_first_party_grant` 与 `identity_first_party_revocation_log`，回退期间发生的敏感撤权不会吊销旧 `grantId`；文档规定回退再升级后执行清空 `identity_first_party_grant`（一方子域会话经 OIDC 自动重建） | 遵循 `site.operations` 输出 7 不修改既有库表结构的向前兼容约束；新表只在当前版本写入 | 若改用只读库表触发器维护撤权会破坏 Better Auth `schema.test.ts` 守卫 | `tasks/t03-identity-and-server-foundation/evidences/design-review-sonnet.txt` | 待开发者知情确认 |
