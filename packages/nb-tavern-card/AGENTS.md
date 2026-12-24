# nb-tavern-card 包入口

本包位于 `packages/nb-tavern-card`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。本文件只保留本包的专属规则。

`@notnotype/nb-tavern-card` 读酒馆角色卡与世界书：归一成一种形状、清洗动态成分、给出报告，并按触发词挑设定。行为合同见 [`roleplay.card-import`](../../docs/specs/roleplay/card-import.md)、[`roleplay.rounds`](../../docs/specs/roleplay/rounds.md) 输出 7、8 与 [`roleplay.untrusted-text`](../../docs/specs/roleplay/untrusted-text.md)。

## 边界

- Owner：w00071（RP 模式）。公开合同是主入口 `.`；`./testing` 只给测试与样例拼卡用，`./samples` 是两张自造的重前端卡。
- 没有运行时依赖，不引用 `node:*` 与 `bun:*`，不碰文件系统与网络，前后端都能用。
- 输入是陌生人写的字节：任何输入都要在上限内结束。不编译、不执行卡里的正则与脚本；自己的正则不写会回溯的重复，成对的块用 `indexOf` 找。
- 清洗不是安全边界：显示一侧按纯文字画，给模型一侧放进材料块；`frontend.entry` 只能放进扮演的沙箱里运行（[`roleplay.trial`](../../docs/specs/roleplay/trial.md) 输出 38）。
- 报告只给码与数据，不写界面文字。

## 测试

`bun test`。样例卡在 `src/testing/build-card.ts`，文字全部自造；不放任何真实卡的内容。

## 完成门禁

`bun run --cwd packages/nb-tavern-card typecheck` 与 `bun run --cwd packages/nb-tavern-card test`。
