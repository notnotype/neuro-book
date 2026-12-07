---
schema: nbook.task/v2
taskId: t05-governance-tooling-trim
status: done
updated: 2026-12-07
---

# 治理工具与规则减量

## 目标与范围

按 t03 治理盘点（[报告](../t03-speed-and-token-reflection/evidences/governance-audit-opus.txt)）的推荐，把靠文字提醒的规则改成工具缺省或机检，删掉闲置与过时的检查、章节和记忆。计划见 [plan.md](plan.md)。

合同：行为合同未变（只改治理脚本、开发工具与治理文档，不涉及产品行为）。

来源：开发者 2026-12-07 对 t03 的盘点结果回复“按推荐做”。

## ## 结果

计划见 [plan.md](plan.md)。四片里做了前三片和第四片的文字部分；执行位置 `.worktree/w00045-t05-governance-tooling-trim`（已删）。

- 切片 1，规则与文档（主工作区）：
  - 测试说明与 `reviewing`、`implementation-planning` 的事故经过挪进 `docs/testing/pitfalls.md` 与两个 `references/lessons.md`（Sonnet 子代理搬、主会话抽查 23 条规则仍在），5acf99b4b。
  - 路由表删 w00005 四行、删 Nuxt 那句、重写 `doc-review`、Work 规则删迁移期说明并改推 `nbdev status`、Issue 与 Project 流程挪进 `docs/standards/public-issues.md`、dev-panel 提案追加决策记录（待决问题 17），1d33a6ec3。
  - `specs/README` 删 v1 过渡的三节，b6accf294。
  - 16 条通用的工作习惯记忆合成 `~/.agent/AGENTS.md` 的“工作习惯”一节，记忆删掉。
- 切片 2，检查脚本（合入 master）：`docs:check` 缺省只查改动文件，删了或改名文件、改了标题时退回全量（只改一份正文时 0.9 秒，全量 21 秒）；删 Task 合同警告、冻结过渡检查、自治包检查、`governance:context` 与 `governance:worktree`、`.agent/tmp` 扫描与 `roles/` 放行；加规则文档体积警告与 planned Spec 里句级 planned 标记的警告。7392b258e。
- 切片 3，工具缺省（合入 master）：`test:affected` 在 master 以外的分支上缺省 `--since master`；提交钩子修暂存文件的空白（只修 `diff --cached --check` 报的、部分暂存的跳过），按路径提交时提交后钩子把真实暂存区对齐到新提交；`postinstall` 设 `core.hooksPath`（已在本机设好）。ff166c6ae、acfa58e16。文字副本删掉，b4ea1b976（根 `AGENTS.md` 只提交了本 Task 的两处，开发者未提交的改动留在工作区）。
- 切片 4：只做了“记录在节点上提交”的一句规则。
- 验证：`scripts` 类型检查与 24 个测试文件 239 条全过；`governance:check`、`docs:check` 与 `--all` 在合并后的内容上无失败；新加的否定断言都做过变异（范围裁剪两处、部分暂存跳过、提交后对齐），改坏时测试失败。

## 与计划不同的地方

- 行数上限没改成字节：开发者面板的编辑器按正则读这张表实时显示，改单位要连带改面板。保留三份入口的行数上限，另加按字节的体积警告（根 `AGENTS.md`、测试说明、Spec 说明、各 Skill）。
- `.gitignore` 只删 `roles/` 的放行：`.agents/issues/README.md`（Issue 草稿规则）仍被 `public-issues.md` 引用。
- `test:affected` 不加“改动不为空却没选到测试就非零退出”：只改文档的 PR 本来就选不到测试，CI 会因此失败；缺省 `--since master` 已消除静默空过。
- 不做 `nbdev task commit`：钩子修空白、`docs:check` 按范围不到 1 秒之后，提交记录已是一条 `git add … && git commit -- …`，收益不抵半天开发。
- 不做注册表由 frontmatter 生成：注册表有人写的“功能域”“说明”两列与几行非 Spec 链接，生成要给约 100 份 Spec 补字段；两张表按成熟度分开也方便读者看哪些还没实现。晋升时挪一行是一次编辑。
- 盘点里给 CI 留 `--all` 的设想没做：CI 传 `--since <基准>`，删除与改标题时自动退回全量。

## 进模板的部分

模板第 3 层（机检）定技术栈时带上：检查按改动范围、遇到删除或改标题退回全量；提交钩子修空白（含按路径提交的对齐）；按改动选测试在分支上缺省对比主分支；规则文档的体积警告。

## 下一步

无。
