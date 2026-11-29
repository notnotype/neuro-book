---
schema: nbook.task/v2
taskId: t07-telemetry-plugin
status: done
updated: 2026-11-29
---

# 遥测插件

## 目标与范围

nbook.telemetry：告知记录与各形态的告知时机、开关的层次、每日上报与在线心跳与立即事件、查看将要发送的内容、非发行构建不发；首批一级只有稳定性一类。

合同：[`telemetry.client`](../../../../../docs/specs/telemetry/client.md)、[`telemetry.protocol`](../../../../../docs/specs/telemetry/protocol.md)。

## 当前状态

2026-11-29 开工，先过设计评审。第 1 轮静态稿在 Lab 草稿区 `drafts/w00053-t07/`（已合入 master），评审板 [`artifacts/review`](artifacts/review/index.html) 已发布，四道题：向导里给两行开关还是只给使用统计、工作台里用通知还是带开关的小卡片、设置页的排法与页名“隐私”、界面上把“匿名统计”改叫“基础统计”。顾问（omp `@designer`）的意见已经采纳进稿子：单独一步、通知优先、设置页先开关后原文、文案不用“匿名”“改善体验”。

第 1 轮评审板的决定（开发者 2026-11-29，四道题都按推荐）：

1. **向导**：新加的一步“发送哪些数据”给两行开关，“基础统计”（初值开）与“使用统计”（初值关）；基础统计关时使用统计不可用。
2. **工作台里的告知**：右下角的工作台通知，不自动消失，动作“打开设置”；点动作或关掉都算告知显示过。不用带开关的小卡片。
3. **设置页**：照图做，页名“隐私”。“数据发送”一组是三个开关（后两个缩进）与“最近一次发送”；“发送内容”一组是下一份将要发送的原文（展开、可复制）；页底“查看完整说明”。
4. **叫法**：界面上叫“基础统计”，文案不用“匿名”“改善体验”，直接写不带哪些标识。

实施计划：[plan.md](plan.md) 第 2 稿（设计审查 Opus 19 条、Sonnet 12 条之后），开发者 2026-11-29 确认（“可以”）；其中替开发者定的三处（老用户的安装周报“更早”、开发构建照常显示告知、清单变化的再告知用同一种通知）按“待确认默认追认”处理。omp 的设计审查还在后台。

搭稿时定下、不用问的：向导由桌面插件拥有，新的一步在遥测插件存在时才出现（宿主经遥测的服务取值，同第 2 步经别的插件的命令写主题）；总开关关时从属开关只停用，原因放进 `SettingsRow` 的状态图标，不加行下文字。

范围：`nbook.telemetry` 插件：告知记录与各形态的告知（首次启动向导加一页、工作台里的非模态告知）、三个设置与设置页、每日上报与重试、在线心跳、立即事件、“查看将要发送的内容”、清单变更的处理、只有发行构建发。

前置：[t06](../t06-stats-plugin/README.md)（只读接口）；收集清单的包在 w00037 的脚手架里建，端到端的验证要 [w00037 t06](../../../w00037-official-site/tasks/t06-telemetry-ingest/README.md)。告知的文字要 [t08](../t08-terms/README.md) 的遥测说明。向导的新一页与设置页是界面，要先过设计评审。

实施进展：第 1 到 7 片与修正批 1 到 5 已在 Work 分支 `feat/w00053-telemetry-feedback-stats` 上完成，2026-11-29 合入 master（`8428b424d`）；`telemetry.client` 晋升为 implemented（`ec6e73e55`），`runtime.desktop-shell` 输出 34 的“发送哪些数据”、`runtime.desktop-update` 输出 11、`stats.local` 输出 17 去掉 planned。审查：第 1、2 片 Opus 11 条；第 3、4 片 Opus 7 条、omp 3 条；第 5、6 片前端 Sonnet 12 条；第 7 片 Opus 7 条、omp 2 条；Spec 逐条核对（Opus）没实现 1、不一致 1、没有测试 3。各轮的处理见 [plan.md](plan.md) 末几节，报告在 `evidences/`。

合入前的验证（合并 master 之后的提交）：`test:affected --since master` 通过（服务端宿主测试的插件名单补上 `nbook.telemetry` 后重跑通过）；`governance:check --since master`、`docs:check` 通过；e2e 十个文件（遥测三份、`desktop-update`、`background-tasks`、`models`、`lab-scenes`、`settings`、`plugins`、`app-package`）64 条里 63 条通过，失败的一条是 `lab-scenes`，挂在 ThemeEditor 的 404（已知原有）与 w00056 t06 首页草稿自己的报错，与遥测无关；遥测的新场景用 `nbdev shot` 的测量核过。

## 留给开发者的

- 在 Windows 上实测一次：开着 NeuroBook（含托盘常驻）关机再开机，看是否被记成崩溃（快速启动不重置开机时刻，已写进 Spec 的已知限制）。
- 发版前做一次不发版的演练：Windows 更新冒烟改为设用户级 `NBOOK_TELEMETRY=off`、按壳的启动日志核对，这条还没在真实 runner 上跑过。
- 再次告知的文案按“待确认默认追认”写进了语言目录，要改只动 `locales/`。
- 生产写入口地址仍为空（空即不发），地址定下后填 `backend/build.ts` 的 `PRODUCTION_INGEST_ORIGIN`，`release:prepare` 会随之核对冒烟作业。
