---
标签: [state:local, state:inject, env:global]
验证入口: ConnectPanel
---

# ExternalAgentSetup

接上模型面板里一个外部 Agent（Codex、Antigravity）的那一页（[connect.md](../../../../../../../../docs/specs/models/connect.md) 输出 18）：进来就检测，再按结果给一步动作。

- 属性 `row: ExternalAgentRow`：宿主给的名字与状态，响应式。
- 事件 `detect`、`install`、`sign-in`、`start`：都由宿主做，组件不起进程、不碰凭据。
- 还没检测过、或上次没装好没登录时，挂上就发一次 `detect`；已经就绪的不再问。
- `env:global`：听 `window` 的 `focus`。没装好或没登录的，窗口重新得到焦点时再检测一次：用户多半刚从安装页或终端回来，这件事只有窗口知道；卸载时取消。
- 状态换了，正文交叠淡入；按钮只有一个主按钮。状态写在 `data-external-setup`。

```vue
<ExternalAgentSetup :row="row" @detect="…" @install="…" @sign-in="…" @start="…" />
```
