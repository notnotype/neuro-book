---
schema: nbook.task/v2
taskId: t05-templates-studio-ui
status: done
updated: 2026-12-18
---

# 模板建书台真实前端实装与书架空态等宽对齐

## 目标与范围

在真实 NeuroBook 书架页接入 nbook.projects v6 模板后端：落地与首次引导彻底解耦的 3 步固定尺寸模板建书台（题材/样书/插件扩展筛选、实时立体书封、模板选项、《星瑕》一键装入）并修齐真实书架空态等宽卡片。

合同：[`workbench.bookshelf`](../../../../../docs/specs/workbench/bookshelf.md) 输出 3、6、7、11 的改写与新增输出 23 到 28、验收 14 到 17；[`ui.workbench-shell`](../../../../../docs/specs/ui/workbench-shell.md) 新增输出 49 与验收 49（启动场景参数）。后端合同不变（[`runtime.projects`](../../../../../docs/specs/runtime/projects.md) 输出 30 到 34）。

执行位置：`.worktree/w00070-t05-templates-studio-ui`，分支 `feat/w00070-t05-templates-studio-ui`。

## 当前状态

2026-12-18 已完成并快进合入本地 master（未 push）：合入的三个提交 5e908eff9、55223abcb、e85c8b8a9（末提交 e85c8b8a9），分支 `feat/w00070-t05-templates-studio-ui` 与 worktree 已清理。合入前已 rebase 到当时的 master（无冲突，Spec 改动 `bookshelf.md` 与 `workbench-shell.md` 随分支保留），复跑 typecheck 退出码 0、bun 142 条、vitest 188 条、e2e `bookshelf-templates`、`bookshelf`、`workbench-scenes` 共 14 条全过。

开发者追认（经协调者 item 38，2026-12-18）：验收通过，三处小偏离按现状接受：
1. 横排与竖排书脊切换留后续：等身份文件与 `update` 有封面版式字段再补（需扩 `runtime.projects`）。
2. 内置模板的选项区待后续：内置模板暂时都没有声明选项，选项区只对声明了选项的扩展模板出现。
3. `plot` 起始场景暂落写作景：内置场景只有写作、设定、Agent 三个。

实现与证据摘要：模板建书台三步固定外框、空书架三张等宽卡、示例书一键装入、启动场景参数 `scene=writing|world|agent`、创建失败的字段拒绝退回第二步；真机截图 14 张在 `evidences/`。

## 本轮的取舍

见上面追认的三项；另：色板是模板预设色加作品色板前五档共 6 档外加“自定义…”；示例书一键装入的书名取模板标题里括起来的部分。

## 下一步

应用首次引导与 OIDC 登录 UI 在 [t06](../t06-onboarding-and-login-ui/README.md)。
