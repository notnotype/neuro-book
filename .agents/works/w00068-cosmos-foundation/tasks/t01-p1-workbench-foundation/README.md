---
schema: nbook.task/v2
taskId: t01-p1-workbench-foundation
status: done
updated: 2026-12-17
---

# Phase 1：packages/cosmos 全栈底座骨架、核心插件与 Vue 3 壳层

## 目标与范围

待补充。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-17 经 nbdev 新建，尚未开工。

## 下一步

待补充。

## 审查与合入记录（2026-12-17）

- 合入：分支 `feat/cosmos-w00068-foundation` 快进合入本地 `master`（未 push）。审查：Claude `reviewer`（Sonnet，前端壳层与工程规范）加 omp `@review`（后端底座；报告尾部被模型安全过滤截断，但 8 个审查项都已有结论）。
- 已修：FTS 删除不同步、检索词 NUL、同指纹不刷新附件与作者、初始化失败漏连接；主密钥权限与“有凭据却丢密钥”拒绝重建、解密丢 U+FEFF；定时器带偏移时间漏报；srcdoc 改用 parse5 拆分并做往返稳定性校验；开发端口拒绝 0；精读弹层改用 nb-ui `ModalDialog`；沙箱内 Escape 转发与被导航走时撤 iframe；启动失败收 RPC 会话；`loadState` 只采纳最新请求；同名 md 与实现对齐。
- 接受并记为已知限制：Agent `localFiles` 同时映射 artifacts 根（宿主专用只读日志目录）；memory 树内硬链接、根被换成链接与校验到打开之间的竞态不防，要防须让 nb-harness 的 `localFiles` 改用目录描述符；`@oh-my-pi/pi-natives` 的直接依赖与 `packages/neuro-book` 一致，没有删。
- 留给 Phase 2（真实页面复原时一并做）：壳层 `.vue` 仍用原生按钮与标签页，尚未换 nb-ui 的 Button、Tabs、AnchoredPopover；界面文案仍写死在模板里，cosmos 还没有 locales；F3 沙箱内脚本自导航只在 dom 测试里验证，未在真实 Chrome 复现。
