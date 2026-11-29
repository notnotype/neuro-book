---
schema: nbook.task/v2
taskId: t02-composer-references
status: done
updated: 2026-11-29
---

# Composer 引用与拖入 Agent 的资源

## 目标与范围

Composer 的 @ 菜单能引用会话、Profile 笔记、临时文件、Skill 等已注册方案里的文件；从资源管理器把这些文件拖进输入框成为引用。bot:// 等 nbook.bots 注册 bots:// 方案后再接（agentGlobalAddress 按会话 owner 展开）。

来源：Work 目标里 t01 之外的部分（t01 的“下一步”，开发者 2026-11-29 同意先开 Task）。

合同：会改 [agent/conversation.md](../../../../../docs/specs/agent/conversation.md) 输出 28（`@` 引用，现在只列项目里的文件，插入 `[名字](project://路径)`）与输出 31（附件的拖入）；引用的打开沿用 t01 晋升的输出 58 与 [workspace/markdown-dialect.md](../../../../../docs/specs/workspace/markdown-dialect.md) 输出 29。`bot://` 依赖 `nbook.bots` 注册 `bots://` 方案（[NeuroBot 提案](../../../../../docs/proposals/neurobot.md) 的记忆一节），现在代码里没有注册，不在本 Task 开工范围。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-11-29 | 开发者：`@` 菜单在作品之外只加当前对话自己的（当前会话的 `home/`、当前 Profile 的笔记、当前会话的临时目录）；别的会话的文件从资源管理器拖进来 |
| 2026-11-29 | 开发者：引用写全局地址（`sessions://<id>/home/…`、`profiles://<Profile>/…`），fork、换 Profile 后仍指同一个文件 |
| 2026-11-29 | 开发者：从资源管理器拖进来的图片也是引用，不复制成附件 |
| 2026-11-29 | 开发者：资源管理器右键加“引用到对话” |

## 当前状态

2026-11-29 完成，合入 master（`dfb1247aa`），Spec 晋升：[agent/conversation.md](../../../../../docs/specs/agent/conversation.md) 输出 28 改写、新增输出 60（拖到输入框插引用）与 61（命令 `nbook.agent.reference-files` 与右键“引用到对话”）；[workbench/files-explorer.md](../../../../../docs/specs/workbench/files-explorer.md) 的“拖动”“右键菜单”；[workspace/resources.md](../../../../../docs/specs/workspace/resources.md) 的 `nbook.files/schemes` 加 `find`（合同版本 2）。

做了什么：

- 挂载方案按名字找文件（`find`），与作品共用一份扫描；路径排名只看起点以下。
- `@` 菜单在作品之外找当前会话的 `home/`、当前 Profile 的笔记、当前会话的临时目录，几处并行、都到了才出列表；查过的结果 10 秒后重查。
- 资源管理器的行拖到输入框上插引用（新落点种类 `WORKBENCH_REFERENCE_DROP`，输入框根上 `data-agent-reference-drop` 画反馈），拖到别处照旧打开；移动不了的行也拖得起来，只能打开或引用。
- 右键“引用到对话”：插进当前对话并聚焦，没有画着的对话时先展开消息视图；加载中先记下，插不进时发提示。

验证：类型检查、`test:affected --since master`、变异检查（6 处，5 处被抓到）、`files-explorer.e2e.ts` 与 `agent-conversation.e2e.ts` 两个文件 57 过 3 挂（245、634 是基线原有失败，547 单独重跑通过）。

审查（[前端](evidences/impl-review-frontend.txt) Sonnet 9 条、[后端](evidences/impl-review-backend.txt) Sonnet 5 条）的处理：

| 发现 | 处理 |
|---|---|
| 后端 1：挂载方案的路径排名把起点算进去，查 `home` 命中全部 | 改：只看起点以下，补用例 |
| 后端 2：中止后不停扫 | 改：中止、方案没了、容器不可用时停扫 |
| 后端 3：符号链接不进 `find` | 改动前就有，只改注释 |
| 后端 4：失败路径缺用例 | 补起点读不了的四种；`stops` 分支的中途中止没有用例（要伪造中途中止的时序，收益小） |
| 后端 5：注释位置、缺省值重复 | 改 |
| 前端 1：同一位置新旧实例交接时句柄被删 | 改：按实例登记 |
| 前端 2：`@` 缓存不过期，`home/` 建出来后仍显示没有 | 改：10 秒后重查 |
| 前端 3：被盖住、等用户回答时照样插 | 改：交回 false |
| 前端 4：只读的三条路径表现不一、加载中直接失败 | 改：加载中先记下；插不进统一发提示 |
| 前端 5：只读、挂载点等行拖不起来 | 改：移动不了的也能拖，只能打开或引用 |
| 前端 6：空查询时 `home/` 的名额被 `artifacts/`、`attachments/` 占满 | 不改：输入一两个字就过滤掉，按目录特判会把 harness 的布局写进菜单 |
| 前端 7：右键超过 100 项无反应 | 不改：几乎不会发生，资源管理器的诊断里看得到 |
| 前端 8：落点样式写死比例、文档缺过渡 | 改：比例与 `--drop-area-fill` 相同并注释，文档补过渡 |
| 前端 9：落点宿主、命令没有单测 | 由 e2e 覆盖（拖到输入框、右键引用） |

晋升前的逐句核对（[核对记录](evidences/promotion-check.txt)，Opus，51 句）：3 句不一致都改了 Spec 措辞（拖动按源计、右键按整个选择；展开消息视图那条路交回成功、之后插不进只发提示；`find` 停扫的条件写成方案没了或容器不可用）。下面 8 句行为与字面一致、没有直接的用例，记在这里：真实的四处组合与条数（单测注入来源表）、fork 与换 Profile 后仍指同一文件（全局地址的性质）、取消拖动时撤掉落点、焦点已在输入框里时插在光标处、图片也是引用（结构保证）、拖到对话的头与只读输入框不收、先把收起的右栏或后面的标签带到前面、展开不了消息视图时的失败。另外，选中的文件夹与它里面的项，拖动并成文件夹，右键按整个选择插入，两个入口条数可能不同（无害）。

## 下一步

无。`bot://` 等 `nbook.bots` 注册 `bots://` 方案后另开 Task。
