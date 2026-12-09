---
schema: nbook.task/v2
taskId: t08-archive-llmlint
status: done
updated: 2026-12-09
---

# 归档 llmlint 与 neuro-agent-harness

## 目标与范围

从 master 删掉 `packages/llmlint`（包名 `llmlint-dev`）与只服务它的 `packages/neuro-agent-harness`，清理引用。

合同：行为合同未变（两个包不属于新应用；`test:affected` 去掉退役包的跳过机制，其余选择规则不变）。

来源：开发者 2026-12-09：“不要 llmlint 了，能先把 llmlint 归档吗？每次都是它报错”；选“两个一起删”，归档照旧文档站的先例：从 master 删除，归档说明写找回的提交。

## 结果

- 合入 master：分支提交 dd984b66a，合并提交见 `git log --grep "w00045 t08"`；根 `AGENTS.md` 的仓库结构另提交 67f649e7f（开发者在该文件有未提交改动，只提交删掉的两行）。
- 删除两个包，移出 workspaces；根 `postinstall` 不再构建 neuro-agent-harness；`.gitignore` 删 28 行；`test-affected` 去掉 `RETIRED_PACKAGES` 与对应用例；文档：PROJECT-STATUS、包边界、`packages/AGENTS.md`、仓库流程、测试说明；[归档说明](../../../../../docs/archived/README.md#已删除的包)写找回命令 `git checkout 3b4d8cc2b -- packages/llmlint packages/neuro-agent-harness`。
- 旧应用：`package.json` 删掉 `llmlint-dev` 的工作区依赖（不删时 `bun install` 失败）；旧应用里导入它的一个测试与两个工作流从此解析不到，旧应用不检查不运行，不处理。
- 留着没改：neuro-book-contracts 给旧应用运行时的 `LLMLINT_*` 环境变量，治理测试里的虚构路径，dev-panel 夹具里录下的终端文字，`docs/research` 与提案里的历史提及。
- `bun.lock`：除删掉两个包的依赖，根目录提升的 `bun-types` 从 1.4.2 变为 1.3.14（各包经 `@types/bun` 仍是 1.4.2）。只有 nb-workflow 的 tsconfig 直接写 `bun-types`，所以验证范围是 `scripts` 与 `nb-workflow` 的类型检查与测试，没有因锁文件改动跑全量。
- 验证：`governance:check`、`docs:check` 通过；`test-affected --package scripts --typecheck` 与 `--package nb-workflow --typecheck` 退出码 0。
- 主工作区删了两个包目录下残留的 `node_modules` 与 `dist`（被忽略的生成物），重新 `bun install`。

## 当前状态

已完成。

## 下一步

无。
