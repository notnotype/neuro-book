# nb-site-feedback-contract 包入口

本包位于 `packages/nb-site-feedback-contract`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。官方站各包共用的规则（依赖方向、迁移、起服务、跑合同测试）在 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)，本文件只保留本包的专属规则。

`@notnotype/nb-site-feedback-contract` 是官方站反馈模块对外的合同（[ADR 0059](../../docs/adr/0059-official-site-one-process-split-ready-modules.md) 决策 2）：路径（`src/path-constants.ts`）、上限与取值表（`src/limits.ts`）、失败码（`src/failure-codes.ts`）、问卷与答卷的格式规则（`src/rules.ts`），以及问卷（`src/survey.ts`）、答卷与应用用的两个地址（`src/response.ts`）、管理接口（`src/admin.ts`）的 schema。行为合同是 [`feedback/protocol.md`](../../docs/specs/feedback/protocol.md) 与 [`site/feedback.md`](../../docs/specs/site/feedback.md)，两处不一致时以 Spec 为准。

## 边界

- 运行时依赖只许 `typebox`，devDependencies 里的工作区包只许测试支持包。
- 使用者：反馈模块、合同测试、官方站前端（只用 `./constants`），以及应用的反馈插件（`nbook.feedback`：服务端插件用包入口，窗口与 `shared/` 只用 `./constants`）。
- 两个入口：`.` 转出全部；`./constants` 只转出不导入 TypeBox 的文件（`failure-codes.ts`、`limits.ts`、`path-constants.ts`、`rules.ts`）与全部类型。`src/constants.test.ts` 顺着运行时导入检查。
- 格式规则只有一份，在 `src/rules.ts`：反馈模块收草稿、发布、收答卷，应用收清单与组答卷，管理面板与作答对话框在页面上校验，都调它。三种口径见 `SurveyMode` 的注释。schema 描述同一种形状，给合同测试核对响应；两边由 `src/contract.test.ts` 用同一批样本对齐。
- 长度按 Unicode 码点：规则函数用 `codePointLength`，schema 用 `codePointPattern`，不用 TypeBox 的 `minLength`、`maxLength`（它们数字素）。前端不能把上限直接交给 `<input maxlength>`（它数 UTF-16 单元）。
- `src/contract.test.ts` 里的期望值照 Spec 的表手写；Spec 改了先改那里，再改合同。

## 完成门禁

```text
bun run typecheck
bun test
```

改了合同，另跑 `nb-site-feedback`、`nb-site-server`、`nb-site-contract-tests` 与应用反馈插件的测试（`test:affected` 按依赖图会选中它们）。
