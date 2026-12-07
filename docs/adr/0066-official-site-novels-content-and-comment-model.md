---
schema: nbook.adr/v1
status: accepted
decided: 2026-12-03
superseded-by: null
---

# ADR 0066：官方小说站内容模型——可变草稿、不可变修订、原修订绑定段评与共享方言核心

- 日期：2026-12-03
- 决策者：开发者
- 关联工作：[w00059 t01](../../.agents/works/w00059-site-novels/tasks/t01-architecture-and-proposal/README.md)；提案 [官方站扩展蓝图与官方小说站](../proposals/site-novels.md)

## 背景

官方小说站既要支持作者在线连续改稿、章节重排、发错章补救与多源导入，又在第一版即同时提供作品评论、章节评论与段落评论，并直接承载 NeuroBook 作者的 Markdown 方言正文（含不能泄漏给读者的 `<comment>` 批注）。

如果按最简单的博客表设计（章节正文直接原地覆盖、段评按段落下标绑定、后端另写一套 Markdown 词法并把净化后的 HTML 当作唯一真相），后续一旦上线改稿、回滚、安全漏洞修复或生态同步，将面对无法低成本逆转的数据腐化与评论大规模错位。

## 决策

1. **目录元信息与正文分表，草稿原地可变、发布修订严格不可变**：
   - `chapters` 只存元数据与两个明确分工的修订指针：`published_revision_id`（当前对外公开修订，未发布/撤回时必为 `NULL`）与 `latest_revision_id`（最近一次冻结修订，撤回时保留作为恢复发布对齐基准）；
   - `chapter_drafts` 承载作者原地自动保存与改稿，带独立单调递增的 `draft_version`；`works` 带独立 `toc_version` 保护卷章重排与导入；
   - `chapter_revisions` 仅在显式发布、导入发布或一键回滚时只追加写入（回滚生成新版本号，不篡改历史行），并由发布幂等键防重放。
2. **段评永久绑定原修订与原句摘要，改稿迁移遵循“高置信迁移、歧义宁脱不错挂”**：
   - URL 与一切评论归属绑定不可变 `work_id` / `chapter_id`；段评顶层主评冻结记录 `origin_revision_id`、`origin_paragraph_key`、`origin_text_hash` 与已净化的 `anchor_quote`，楼内回复不单独存锚点；
   - 改稿重发时对高置信匹配段落保持稳定 `paragraph_key`，对存在歧义（如重复短句无法唯一对应）或大改段落统一转为 `detached` 历史区展示；回滚仅在目标修订对应块的 `text_hash === origin_text_hash` 时自动重挂；每次发布事务结束保证零悬空 `attached` 评论；
   - 公开合同只固化可验证的锚定与不变量，不把具体相似度阈值锁死为外部契约。
3. **三类评论统一模型与三态独立软删除**：
   - 作品评论、章节评论与段落评论统一使用两层扁平结构（顶层主评 + 楼内回复），分离评论者自删（不可被作者或管理员逆转）、作品作者隐藏、管理员移除三个独立状态位；可见计数口径在气泡、列表与历史区严格统一（只计可见评论，不计脱敏占位）。
4. **共享零前端依赖的 `@notnotype/nb-markdown-core`，发布安全 HTML 视为可重建缓存**：
   - 将纯 TS 的 NeuroBook 方言词法、批注识别与写作字数算法从 `@notnotype/nb-markdown` 与 `word-count.ts` 抽入零 Vue/Tiptap 依赖的 `@notnotype/nb-markdown-core`，供桌面端、`nb-canon` 与官方小说站共享唯一真相源，同时不污染 `nb-site-server` 的依赖白名单；
   - 小说站独立维护发布白名单净化器：由同一份安全公开块树派生 `rendered_html`、`plain_text`、`anchor_quote` 与公开摘录，对畸形/未闭合 `<comment>` 标签采用失败关闭（拒绝发布并提示修正）；每条修订记录 `sanitizer_version`，`rendered_html` 可按规则版本重建而不改动 `paragraph_key` 与评论锚点。
5. **不提前固化未定型的外部同步树字段**：第一版仅建本版实际使用的平面分卷与章节结构；未来接入 NeuroBook `.zip`（含嵌套 `<group>`）或客户端直推时，明确树映射与同步冲突规则后再以向前兼容迁移追加可空列。

## 备选方案

- **段评按段落数组下标绑定或正文内嵌 HTML 锚点注释**：前者章首增删一段即整章错位，后者破坏纯文本可读性且易被粘贴覆盖，放弃。
- **所有自动保存都写入修订历史表**：长篇写作高频自动保存会迅速膨胀 SQLite 与 7 份全量备份，放弃。
- **在 `nb-site-novels` 另写一套独立 Markdown 词法与字数统计**：会与桌面端在批注边界、方言标签与字数统计上分叉，后续统一时还会改变已发布作品字数，放弃。
- **第一版即按本地 `binder.xml` 预建 `source_volume_key` 等字段**：本地 `<group>` 允许嵌套且尚无稳定 ID，平面预留列无法无损承载树结构，放弃。

## 后果

- 第一版即获得版本历史、一键回滚、改稿不丢段评、不泄露批注与安全规则可热重建的长期基础，同时保持实现切片可控（首版不含逐行可视化 Diff 与协同编辑）。
- 需前置完成轻量 `@notnotype/nb-markdown-core` 抽包任务，并在 `architecture.test.ts` 中登记其零前端依赖白名单。
- 作品、章节、草稿与修订的每条写接口都须按版本字段校验并发冲突，前端工作台须提供清晰的冲突提示而非静默覆盖。
