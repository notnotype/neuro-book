# t07 实施计划：窗口失败页与握手的失败投影

## Context

矩阵 M2：`WindowState` 的六种失败都带一整句中文 `reason`，失败页把它和标题并排显示；握手 `reject` 帧的 `message` 也这样直接出现在页面上。依据 ADR 0034 决策 1、2，[t03 计划](../t03-failure-projection/plan.md)总则 1、2、8、11，Work README 第 8 条（失败页语言，已由 `web/host/locale-hint.ts` 实现）。

2026-12-19 重核：标题与提示已按状态取自宿主目录（w00028 t03），状态本身就是闭合的码。剩下的是原文的位置与语言。

## 技术选型

详情用浏览器原生的 `<details>`，不用 nb-ui 的 `DetailDialog`：失败页在插件与主题之前就会出现，只能用系统颜色与宿主自己的样式（`FailurePage.md`），而 nb-ui 的对话框靠主题变量画。原生元素自带键盘操作与展开状态，正文可以直接选中复制。

## 关键设计

- **`src/web/host/window.ts`**：失败状态的 `reason` 改名为 `detail: string | null`，是开发诊断原文，经 nb-runtime 的 `describeDiagnosticError` 脱敏并截断；没有原文时为 `null`，不拿状态名顶替。本文件产出的原文改英文。
- **`src/web/FailurePage.vue`**：主文案是标题与提示；`detail` 不为空时给“详情”。`src/web/mount.ts` 的首次导航失败照同一形状。
- **握手**：`nb-runtime/src/remote/` 的 `reject` 与终态的 `message`、`nb-host/src/web/remote-session.ts` 的原因、`src/server/projects/manager.ts` 绑定被拒的说明、`connection.ts` 与 `endpoint-refresh.ts` 的错误，一律英文。帧形状与含义不变，不升 `WIRE_PROTOCOL_VERSION`。
- **nb-host 的 `reason` 字段名不改**：它与 cosmos 共用，含义本来就是给诊断的说明，只在注释里写明。

持久载体：无。

## Spec

`runtime/browser-host.md` 的“失败呈现”：页面按状态说明情况与下一步，诊断原文收在“详情”里，标“（planned）”。`runtime/plugin-channel.md`：握手的 `message` 是英文开发诊断，宿主按 `reason` 分支与取文案。

## 验收映射

| 行为 | 覆盖 |
|---|---|
| 主文案按状态取，原文只在“详情”里，没有原文时没有这一节 | `FailurePage.dom.test.ts` |
| 各失败带状态与脱敏的原文 | `window.test.ts`（真实后端与真实 WebSocket） |
| 握手被拒的 `reason` 码 | `nb-runtime` 的 `routing.test.ts`、`protocol.test.ts`（已有） |
| 真实页面上失败页与“详情” | `e2e/rpc.e2e.ts`，以及断言失败页原因的 e2e |

## 不做

远程调用的其它 `detail`（参数不可序列化等）改英文：归 t04，它们只进“详情”。
