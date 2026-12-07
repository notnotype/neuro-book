---
schema: nbook.work/v1
workId: w00060-issue-triage-fixes
issueId: null
status: active
updated: 2026-12-07
---

# GitHub issue 与 PR 的小修

## 目标

统一管理不用深入设计、不另开 Work 的 issue 修复与外部 PR 的收尾（2026-12-07 分拣）

## Task

外部 PR 审过后在本地合入、保留原提交（开发者 2026-12-07 同意）；push、在 PR 与 issue 上评论、关闭仍是远端写入，做之前先问。代码分支 `fix/w00060-issue-triage-fixes`。

| Task | 内容 | 来源与现状 |
|---|---|---|
| [t01](tasks/t01-archived-child-sessions/README.md) | 父会话被归档后，子会话不进顶层列表 | #273；`docs/specs/agent/conversation.md` 输出 38 已写明，是实现错。PR 274（草稿，39+/11-）改 `agent/web/session-list.ts`，可评估直接合 |
| [t02](tasks/t02-preview-cache-budget/README.md) | Agent 预览缓存加总量上限 | #279；PR 281（草稿，43+/8-）：128 项、32 MiB，新错误码 `result-too-large`，改 `agent/sessions.md` 两句；数字要开发者认可 |
| [t03](tasks/t03-restore-scroll/README.md) | 关标签再开时恢复 Markdown 的滚动位置 | #149（旧时期开的，需求仍成立，没关）；两种编辑器都要接 |
| [t04](tasks/t04-chinese-skill-names/README.md) | Skill 名称允许中文 | PR 272；放宽了 `name` 的字符集，连全角数字也允许，和 Spec 里“遵循 Agent Skills 标准”不一致，也没处理 Unicode 归一化；字符集要开发者拍板 |
| [t05](tasks/t05-explorer-folder-motion/README.md) | 资源管理器展开收起时行重叠 | PR 271 与 master 冲突：资源树已换成 nb-tree 的 `VirtualTree`（w00039 t50）。有人报告 v0.19.2 仍能看到重叠，没复现过；要在新实现上重做 |

## 2026-12-07 分拣结论

- 已关闭：nb-story 已修好的 #256–#259（逐条核对了提交与现有代码，留言写明提交号，从 0.2.0 起已发布）；v2 重建（2026-10-03）之前开的旧应用 issue 79 条，加上针对旧界面的 #250、#251，共 81 条，统一按“不计划”关闭，并留言请按新版本重开。#149 没关，归 t03。
- 要设计，不归本 Work：#276（长对话首屏要等整条历史：没定的是加载完之前能不能操作）、#277（资源管理器按会话分组，w00058）、#270（macOS 桌面，w00046）、#264、#266（nb-story 的抽取质量）。
- #280 与 PR 282：为一处很小的内存泄漏，给 `ProjectsService` 加了新的公共方法，还碰到项目生命周期。开发者 2026-12-07 定：不合，记为已知限制（写在 `docs/specs/workspace/files.md` 的“目标与非目标”）。GitHub 上还开着。
- PR 278（作品关系树等，2868 行的新功能）：开发者 2026-12-07 定：搁置，等 w00039 t48（plot 统一）做完再评估。GitHub 上还开着。
