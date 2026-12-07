---
schema: nbook.task/v2
taskId: t27-state-migrations
status: done
updated: 2026-12-07
---

# 状态根数据的统一迁移

## 目标与范围

开发者 2026-12-01 在 t09 的设计里看到“启动时把 bot 目录从 `<状态根>/user/bots/` 改名到 `<状态根>/bots/`”的搬迁代码，定下：兼容旧设计的迁移不写进业务代码，要么直接不兼容，要么统一做一个迁移脚本；这次选统一的迁移脚本。

本 Task 设计全应用的状态根数据迁移机制：迁移放在哪、谁在什么时候跑（服务端启动前、命令行）、怎样记已经跑过的迁移（版本号或迁移记录）、失败与中途被杀怎么办、多个进程、装回旧版本、发版冒烟怎样覆盖。第一个迁移是 bot 目录搬迁（t09 的决定 1，草稿里 `bots.md` 的“搬迁 bot 目录”一条与它的五种情况可作输入）。[t30](../t30-bot-create-delete/README.md) 起 `user/bots/` 下还有删除 bot 留下的 `.removed-<id>/` 目录与删除标记，搬迁时一起搬（2026-12-02 记）。

不做：业务插件各自在激活里做的搬迁；已有插件存储自己的格式版本（例如会话日志的 `needs-migration`）不在本 Task 改。

合同：待定（新建 Spec，可能在 `runtime/` 下）；先查 `docs/standards/code/common.md` “迁移完整切换消费者并删除旧入口”与 `storage/boundaries.md` 的迁移相关句。

依赖：无。t09 的目录搬迁等本 Task。

来源：开发者 2026-12-01 答 t09 设计要点（“我们的项目中不要有这种写法，要么就直接不兼容旧设计，要么就是统一做一个 migrate 脚本”），随后选“先做统一的迁移脚本”。

另记（t09 第 2 轮审查 Opus 第 7 条）：t21 的已知限制让用户在资源管理器里删掉误建的 `avatar-user.*` 目录，但 `bots://` 不许浏览器删、搬出 `user://` 之后 `user://bots` 这条路也没了；搬迁时给这种残留一个出路（迁移里清掉或报出）。

## 决定

1. 开发者 2026-12-03 答[待定问题](questions.txt)：迁移失败时不启动、桌面壳与 `nbook start` 给出说明（问题 1）；账本里有当前版本不认识的迁移（装回了旧版本）时拒绝启动（问题 2）；只备份真正改写的文件与记录旧值，放 `<状态根>/migration-backups/<迁移 id>/`，不自动清理（问题 3）；用 v0.19.2 真跑一次产出状态根夹具，迁移测试从真实字节起步，发布后的升级冒烟再加检查，流水线里的双版本作业第一版不做（问题 7）。
2. 其余按推荐、开发者没另说：第一版不做 `nbook migrate` 命令（问题 4）；`avatar-user.*` 残留目录改名成不是头像位置的名字、不删（问题 5）；旧位置是链接或跨磁盘时失败并说明怎么修、不退回逐个复制（问题 6）。
3. 开发者 2026-12-07 取消第二条迁移：星璃岗位沿用旧 key（[t31](../t31-lyra-profile/README.md) 决定 6），0002（岗位 key 改名）不做。本 Task 只剩迁移运行器与 0001（bot 目录从 `user/bots/` 搬到 `bots/`，t09 决定 1）。omp 设计审查（[报告](evidences/design-review-omp.txt)，27 条：阻断 5、重要 21、建议 1）里只因 0002 才有的约 11 条随之作废；其余按“过度防御的不改”逐条取舍，等 Opus 审查到齐一起处理。

4. 2026-12-07 主会话接受计划第 2 稿提的两处超出字面的做法：退出码分 78（迁移失败，修好后重试）与 79（状态根被更新的版本整理过，要装回更高版本）；第二份夹具取自 t30 之后、t27 之前的 master 提交（v0.19.2 没有墓碑与删除标记，覆盖不到已删 bot），README 里写明提交号。退出码是桌面壳与服务端之间的约定，两边同版本发布。

## 当前状态

已晋升 implemented（日期 2026-12-07）：`runtime/state-migrations.md` 改 `implemented`，补了“实现合同”与证据三行，注册表一行移到已实现；server-host、cli、bots、memory 里 t27 的 planned 标记全部去掉，被取代的旧句已删。保留 planned 的只有桌面壳验收 21（`runtime/desktop-shell.md`“状态迁移失败与被更新版本整理过”）：没有壳级用例，零件各有测试（`owned-server.test.ts` 两例加被抢先认领一例，壳的失败重试循环用通用用例）。

2026-12-07：S1 至 S3 做完并合入 master（迁移运行器与启动序列、0001 与 bots 换位置、上一版夹具与冒烟）；CHANGELOG 已写；实现审查（Sonnet）见 [`evidences/impl-review-sonnet.txt`](evidences/impl-review-sonnet.txt)。Spec 晋升前逐句核对（Sonnet）：没有“没实现”的句子，6 处与字面不一致已改准 Spec，5 条缺测试（T1 至 T5）已补并合入（变异检查都按预期失败），见 [`promotion-check-sonnet.txt`](evidences/promotion-check-sonnet.txt) 与 [`promotion-tests-report.txt`](evidences/promotion-tests-report.txt)。没补的：失败说明文字（T6）、进程级字段与 schema 2（T7）按“过度防御不改”处理，桌面壳整体验收 21（T8）没有壳级用例，所以那一句保留 planned。晋升不等开发者批准（开发者 2026-12-07 定，沿 2026-11-17 的规则）。

## 下一步

无。不属于本 Task 的已知问题，另开 nb-host 的 Task：认领在 `<根>/server.sock` 路径超过 100 字节时按进程环境选地址（`nb-host/src/server/claim.ts:136-142`），两个环境不同的进程可能同时认领同一个状态根（omp 审查第 1 条）；迁移依赖认领的独占。
