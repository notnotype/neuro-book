---
标签: [state:local, state:inject]
---

# CausalNetPage

因果网图工作台编辑页容器组件（对应 `docs/specs/plot/causal-net.md`）。

## 职责

- 接入工作台编辑器页状态（`CausalNetPageState`：当前世界线与排法方向）和窗口级 `PlotBeatsSharedStore`。
- 负责未开作品空态、首次读取失败（`ReadFailure` + 重试）、初次加载中提示，以及世界离线或只读时的降级横幅与只读穿透。
- 就绪后在铺满的画布区域内渲染 `StoryBeatNet`。
- 画布的世界线与窗口在看的线（`reads.line`）互相跟着换。
- 在因果景的枢纽里（`hub`）给画布的岛头放“视角”下拉：从 `beats/actor-lens.ts` 取一个人对各拍所绑秘密的知情，交给画布；切到其它页签退居后台时暂停重读并收起下拉、把前台状态同步给 `StoryBeatNet`；没给 `client` 时没有这一项。
