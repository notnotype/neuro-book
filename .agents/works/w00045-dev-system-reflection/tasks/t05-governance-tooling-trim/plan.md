# 治理工具与规则减量：实施计划

## Context

开发者 2026-12-07 问“治理里有没有多余的、对现有模型已经过时的”，t03 派 Opus 盘点，报告 [governance-audit-opus.txt](../t03-speed-and-token-reflection/evidences/governance-audit-opus.txt)（下称“报告”，条目写“报告第 N 条”）。开发者对推荐的回复是“按推荐做”。

盘点的结论：确实过时的不多；更多的是规则写成文字却不被遵守（报告第 7 条：`diff --cached --check` 单独一步写了五处，仍有 543 次用 `&&` 串着），或者工具的缺省值不好、要靠规则去补（第 14 条）。所以这个 Task 的方向是：能交给工具缺省或机检的，就从文字里删掉；闲置的检查、章节和记忆直接删掉。

已在 t03 做完、不在本 Task 范围：三处规则矛盾、合入与清理 worktree 的决定写进文档、记忆索引压缩、omp 编码一节删除。

## 技术选型

- 提交钩子：用 Git 自带的 `core.hooksPath` 指向仓库里的 `scripts/git/hooks/`，不引入 husky 或 lefthook。只有一个钩子，引入钩子管理器不划算；worktree 共用 `.git/config`，所以设一次就对所有检出生效。
- 其余都改现有脚本，不引入新依赖。

## 关键设计

### scripts/ci/check-documentation.ts（报告第 1、6、13 条）

- 缺省只查改动的文件，加上“链接指向本次改名或删除的文件”的那些文件。改动文件列表复用 `scripts/utils` 里 `change-scope` 已有的函数；`--all` 保留全仓扫描，CI 与合入前用它。
- 删掉对 `docs/specs/README.md` 冻结过渡章节的必需检查。
- 新增警告：`status: planned` 的 Spec 里不该再有句级“（planned）”标记。
- Spec 注册表改由 frontmatter 生成：`docs:check --fix` 重写 `docs/specs/README.md` 里注册表的那一段（用标记注释圈出来），手工编辑注册表的步骤删掉。

### scripts/ci/agent-governance.ts（报告第 2、3、4、12 条）

- 删除“新 Task 必须链接 Spec”的警告。
- 删除六个自治包的集合与相关检查；`docs/modules/monorepo-boundaries.md` 里的那一行改成普通包。
- 删除对 `governance:context`、`governance:worktree` 入口的存在性检查；保留 symlink 与 junction 拒收。
- 删除 `.agent/tmp` 全仓扫描，删除 `.gitignore` 里对 `roles/`、`issues/` 的放行。
- 文件长度上限按字节算，范围加上 `docs/testing/README.md`、各 `SKILL.md`、`docs/specs/README.md`；超过只给警告，提示把案例挪进经验文件。

### scripts/cli（报告第 4、14 条）

- 删除 `agent-context.ts`、`create-agent-worktree.ts` 及根 `package.json` 里的两个入口。
- `test-affected.ts`：当前分支不是 `master`、又没给 `--since` 时，缺省用 `master`；改动文件不为空、却一个测试都没选到时，以非零退出。

### 提交钩子（报告第 7 条）

- `scripts/git/hooks/pre-commit`：对暂存的文本文件去掉行尾空白与文件末尾多余的空行，然后重新暂存。只处理暂存区里的内容，不碰未暂存的改动（同一个文件既有暂存部分、又有未暂存部分时，跳过并给出提示）。
- 根 `package.json` 加 `postinstall`：执行 `git config core.hooksPath scripts/git/hooks`。

### nbdev（报告第 9 条）

- `nbdev task commit <W> <T> [-m 说明]`：路径限定提交这个 Task 的目录，以及参数里额外列出的路径；内部按顺序做空白修正、只查改动文件的链接检查、`git add` 与 `git commit -- <路径>`。一次调用代替现在的三到四次。
- 文档写进 `packages/dev-panel/docs/cli.md`。

### 规则与文档（报告第 4、5、7、9、10、13、16 条）

- 根 `AGENTS.md`“发命令前”：三条提交相关的合成一句“提交、合入、push 和会改文件的步骤不与前面的检查串在一条命令里，看退出码再走下一步”；`diff --cached --check` 那条改成“空白由提交钩子修正”。`docs/testing/README.md`、`repository-workflow.md` 里的同一条一并删除。
- `.agents/works/README.md` 与 `AGENTS.md`：`governance:context` 改为 nbdev 的命令；写明“记录在节点上提交（计划定稿、一片提交、审查处理完、交付），用 `nbdev task commit`”。
- `.omp/RULES.md`：缩成三行，其余指向根 `AGENTS.md`。缩之前先在 omp 里核实它会同时加载根 `AGENTS.md`（报告第 5 条，这一点是推断）。
- `docs/specs/README.md`：删除“冻结过渡规范”“规范缺口”“Reference 迁移合同”三节与开头的迁移说明。
- t01 中至今没做的几条（第 3、6、8、12、16、21 条，报告第 10 条）：删掉迁移期的说明、路由表里 w00005 的 4 行、Nuxt 那一句、过期的修订说明；把 `docs/testing/README.md` 里的事故叙述挪进 `packages/neuro-book/docs/testing-pitfalls.md`。

### Agent 记忆（报告第 11 条）

约 18 条纠正工作习惯的记忆，合成 `~/.agent/AGENTS.md` 里的一节“工作习惯”，每条一句判据；合成后删掉对应的记忆文件与索引行。

## 切片

1. **规则与文档**：上面“规则与文档”一节里不依赖新工具的部分（`specs/README` 删除三节、t01 遗留、事故叙述外移、`works/README` 的命令名），以及记忆合成。只改文档，在主工作区路径限定提交。
2. **检查脚本**：`agent-governance.ts`、`check-documentation.ts`（不含注册表生成），删除两个 cli 入口。在 worktree 里改，跑 `scripts` 的测试。
3. **test:affected 与提交钩子**：做完后删掉对应的文字副本与记忆（`test-affected-needs-since-after-commit`、`no-pipe-before-chained-git` 等）。
4. **nbdev task commit 与注册表生成**：做完后改 `works/README` 的提交说法。

每一片在 worktree `.worktree/w00045-t05-governance-tooling-trim` 上提交，切片 2 到 4 做完后合入 master。

## 验收映射

不改产品行为，没有 Spec 条目。按片验收：

- 切片 2：`bun run governance:check`、`bun run docs:check`（缺省）与 `bun run docs:check --all` 在 master 的内容上结论一致（除删掉的检查外）；`scripts` 下对应测试通过。
- 切片 3：在分支上提交一处改动后，不带参数跑 `test:affected` 能选到测试；故意提交一个带行尾空白的文件，提交后检查已没有空白。
- 切片 4：`nbdev task commit` 在一次调用里完成提交，并且只提交了限定的路径；`docs:check --fix` 生成的注册表与原注册表在每一份 Spec 上一致。

## 验证

- 切片 2、3：`bun run --cwd scripts test`（按实际的脚本名）与 `bun run test:affected --since master`。
- 切片 4：`packages/dev-panel` 的测试。
- 不跑 e2e：这些改动不碰应用。

## 不做与风险

- 不改 Spec 晋升前的逐条核对，也不改审查分级（报告第 6、15 条，这两项仍在抓到真问题）。
- 风险：提交钩子对所有会话生效。它改写暂存内容，可能撞上别的会话在主工作区的部分暂存。缓解办法是遇到部分暂存就跳过，不改写；钩子失败时只给警告，不拦提交。
- 风险：`docs:check` 只查改动文件后，会漏掉别人删了文件、留在本次没改的文件里的断链。CI 与合入前仍跑 `--all`。
