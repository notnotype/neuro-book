# 通用包测试合同（2026-09-11）

适用于 `packages/agent-*` 这类领域无关通用包；由 Issue #193 的 `D-TEST-01` 决定（记录见 `.agents/works/w00002-neuro-agent-harness-redesign/tasks/t01-product-host-success-research/walkthroughs/006-decision-record.md`）。与本文其余规则叠加；测试写法以[测试写法](README.md#测试写法)为准。

- **先写测试**：新行为先写失败测试再实现；场景、失败方式与 bug 修复按[测试写法](README.md#测试写法)。
- **只测关键**：覆盖公共合同、边界与上限、失败与恢复、并发与顺序、资源释放；不写镜像实现、措辞或框架行为的测试；不为可逆小改动强制测试。
- **Smoke 必测**：每个包至少一条 smoke（包入口可导入 + 一条最小真实路径）。
- **分层**：L1 纯函数单元 / L2 公共合同 / L3 组件集成（替身须与真实实现对过契约）/ L4 真实进程与 IO——包内必须有 L1–L3，L4 至少覆盖一条真实边界；L5 宿主验收不属于包。
- **放置与运行**：测试放在包内（`src/**` 或 `tests/**`，与被测源码同包）；运行器用 Bun 自带测试器 `bun test`，不引入 vitest 配置；包脚本 `test`/`typecheck` 可独立执行（`bun run --cwd packages/<pkg> test`）；导入使用包内相对路径或包名，禁止 `nbook/*` 等产品别名；不得依赖产品 workspace、Prisma 或 `@earendil-works/pi-*`。
- **真实 LLM 不 mock**：需要模型响应的测试调用真实模型，不伪造 API 数据；命名、开关与凭据见[真实模型测试](README.md#真实模型测试)。
- **测试支持**：`@notnotype/neuro-book-test-support` 仅作 devDependency；包若离开本仓需自带等价物。
