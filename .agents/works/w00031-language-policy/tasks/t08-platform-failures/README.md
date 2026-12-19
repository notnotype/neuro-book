---
schema: nbook.task/v2
taskId: t08-platform-failures
status: done
updated: 2026-12-19
---

# 设置、存储、项目与插件平台的失败投影

## 目标与范围

各码表补全并用共用件兜底；存储 14 个码；`entryReason` 合一；插件页激活失败的原文进详情（t03 计划矩阵 M3 除文件部分、M6、M14）。做法与“不做”见 [plan.md](plan.md)。

合同：[`workbench/views.md`](../../../../../docs/specs/workbench/views.md) 输出 2、5，[`settings/settings-window.md`](../../../../../docs/specs/settings/settings-window.md) 输出 4、5、14、20、23，[`settings/configuration.md`](../../../../../docs/specs/settings/configuration.md) 输出 5、24，[`workbench/bookshelf.md`](../../../../../docs/specs/workbench/bookshelf.md) 的“失败与恢复”，[`runtime/plugin-install.md`](../../../../../docs/specs/runtime/plugin-install.md) 输出 10，[`network/egress.md`](../../../../../docs/specs/network/egress.md) 的网络页。

## 当前状态

2026-12-19 完成。

- 设置、作品与书架、模型、网络、联网搜索、插件页的失败主文案按码取；认不出的码用宿主的中性文案；服务端原文进通知、设置窗与视图的“详情”，原位放不下“详情”的记诊断。
- 设置没保存成的 14 个码合成一张表（`src/shared/settings-failure-text.ts`），设置窗与各插件设置页共用；设置远程合同因形状变化升到版本 3。
- 视图与插件加载失败的原因只有一处写法（`src/web/entry-failure.ts`），原文在“详情”里。

## 审查

一轮，16 条，改了 14 条。两条是真缺陷：插件页列表读取失败的说明没有去处；设置远程合同升到版本 3 后，打包冒烟 S9 手写的请求帧仍是版本 2。

不改的：

- 第 10 条，带“详情”的通知不自动消失：这是通知 Spec 已有的规则，设置没保存成的通知因此会留到用户关掉。记进“待确认”。
- 第 11 条，安装与操作失败时列出服务端说明：多数是要用户或插件作者照着改的（清单不合规、版本不符、路径被拒），保留直接显示；其中中文诊断改英文归 t04。

## 验证

- 类型检查：应用包三段通过。
- 单测：`bun test` 885 条，1 条旧断言改后单独重跑通过；组件测试 652 条，2 条没过：`SearchSettingsPage` 是旧断言，已改；`ProvidersPage` 的“地址框里改了地址直接点检测”是原有失败，只在整批组件测试并行跑时出现：基点 `ae3ee3c2e` 上整批跑停在同一行，单独跑这个文件，本分支与基点交替各 6 遍都过。
- e2e（`bookshelf`、`network`、`plugins`、`models`、`settings`、`web-settings`、`workbench-side-rail-segment`、`workbench-views`）：本 Task 的行为都通过。过程与没过的：
  - `settings`、`models` 第一轮成片等不到设置齿轮：w00066 t05 把默认外壳改成写作场景，那里没有活动栏，这两份用例没有跟着先切到 IDE 模式，master 上同样缺。补上 `enterIdeMode` 后 32 条过 30 条；剩下两条是旧断言（统计插件在活动栏加了一项、nb-ui 的滚动区组件已删），改后通过。
  - `workbench-views` 的“加载失败与渲染出错”仍在说明里找异常原文，改成从“详情”里读，通过。
  - 没过 4 条，都是工作台的几何与配色，本 Task 没有改到：`workbench-side-rail-segment`“窗口窄到给不出展开的宽”（右栏 398，期望 400）、`workbench-views` 的“颜色取主题 token”“拖动边界的悬停线”“活动栏放不下时”。最后一条早有记录，是 master 上原有的失败；前三条在合并基点 `ae3ee3c2e` 的对照检出上同样失败，也不是本 Task 带来的。
- `governance:check` 通过；`docs:check` 只剩开分支时就有的 `docs/specs/onboarding/first-run.md` 与 `docs/specs/runtime/account-login.md`。
- 合并 master 后的整体检查补出两处本 Task 的遗漏，已改：
  - 设置的合同模块为了一张码表引入 `plugins/settings/shared/layers.ts`，把层合成的实现带进了插件 SDK（`src/sdk/surface.test.ts` 失败）。码表拆到 `layer-text-problems.ts`；SDK 的公开面多出它与 `shared/settings-failure-text.ts` 两个叶子模块，已登记。
  - `FailureDetail` 没有登记 Lab 场景，补了居中、靠左、没有原文三个。在手机与自由画布上截图，没有越界；长原文停在 12 行、在里面滚动。没有跑 `lab-scenes` 整份：它会被原有的 Lab 登记警告挡住。
- 打包冒烟（S9）在提交 `6e4177c35` 上通过：`NBOOK_TELEMETRY=off bun run release:smoke`。14 个包的清单检查与打包、nb-story 与应用的安装启动、托管入口、桌面载荷、SDK 生成插件与安装后重启加载都过了。不设 `NBOOK_TELEMETRY=off` 时冒烟会拒绝运行。
- 合并 master 后重跑 e2e：上面 8 个文件排除已知失败后 102 条，`settings`、`models` 全过。首轮 1 条没过，`workbench-side-rail-segment.e2e.ts:788` 的“底段”那条停在等工作台外壳出现，重跑 3 遍都过，归为负载。已知失败的 4 条仍停在原来的断言行。

## 待确认

- 设置、书架的“没有保存”通知带了“详情”，按通知的现行规则不再自动消失，连着失败几次会留下几条。
- 模型服务的 `invalid-value` 仍把服务端说明跟在后面：说的是地址、重名这类要用户改的原因，原文是英文，中文界面里会夹一句英文。
- 新增共用组件 `FailureDetail`（“详情”按钮加展开的原文）：`DetailDialog` 不是独立组件，原位失败用不上它。
- 开放域的目录存在性查询没有使用方，没有做。
- Agent 工具“新建作品”等失败时，给模型的中文句子里会夹服务端的英文说明。

## 下一步

本 Task 没有剩余；接着做 [t09](../t09-agent-qa-failures/README.md)。
