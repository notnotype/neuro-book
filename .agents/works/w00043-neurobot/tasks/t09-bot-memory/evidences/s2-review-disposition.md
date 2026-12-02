# t09 S2 实现审查的处理（Opus 审 S2，omp 审 S1+S2）

报告：`s2-review-opus.txt`（3 条：重要 1、建议 2），`s12-review-omp.txt`（3 条：重要 1、建议 2，另记 1 条原有问题）。

| 来源 | 结论 | 处理 |
|---|---|---|
| Opus 2：没有作品的会话经全局地址 `projects://<id>/…` 写作品，绕过 `project://` 的拒绝规则（S1 修正的 `ROOT_ABSENT` 引入） | 成立，接受取舍 | 开发者 2026-12-02：审批规则几乎没人用，保持最低限度能用、不再为它加机制、不再问。`permissions.md` 输出 8 记为已知限制（`a3debdc4d`） |
| Opus 1：“照字面比”的两项（`persona.md`、`memory/`）改成前缀比对，测试照过 | 成立，要改 | 补拒绝名单用例：`memory.md`、`memory-old/a.md`、`persona.md.bak` 等 |
| Opus 3：`bots.container-failed` 与容器不可用时的 `root-gone` 不在 Spec | 成立，要改 | `memory.md` 失败表补两行 |
| omp 1：把目录复制或移到 `persona.md` 上，只按最外层授权，人设读不出、两个槽都取不到新快照 | 成立，接受取舍 | 只有用户在资源管理器里这样做才会出现，挪走即恢复；堵住要给文件服务的授权加目录项类型，收益不值。`memory.md` 已知限制写明 |
| omp 2：`memory.md` 的表里“`people/` 还不在”一行 `auto` 列仍写“问审批模型” | 成立，要改 | 改成“放行（`auto-writes`，不是 `own`）”，同 `permissions.md` |
| omp 3：冷启动时根订阅到 `changed` 的整条链没有贯通的用例 | 成立，要改 | `bots.test.ts` 补真实冷启动用例：方案发布时订阅根，断言首次列表、`changed` 与重列，不数事件循环轮次 |
| omp 原有问题：容器被换成普通文件时，已有 bot 从列表消失（`f9f8b04a7` 上就这样） | 原有，概率很低 | 不在本 Task 修，记在 t09 README 的后续 |
