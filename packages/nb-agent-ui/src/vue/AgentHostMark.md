---
标签: [state:local]
别名: ["托管标识", "Host mark"]
---

# AgentHostMark

会话由谁托管：名单每一行右侧同一列的一枚小标（[`conversation.md`](../../../../docs/specs/agent/conversation.md) 输出 82）。只给 [`AgentSessionRow`](AgentSessionRow.md) 用。

## 布局与交互

16px 的格子里居中一枚 14px 的图标。`mask` 与 `class` 图标跟着文字色、淡一档，给最常见的 NeuroBook；`image` 是品牌原图，保留原色，外部引擎一眼挑得出来；不加底、不裁角，自带底色的图由宿主换成没有底的（Codex 就是），暗色下才不会是一块白。悬停提示与读屏名都是 `host.label`，整句由宿主写，例如“Codex 托管”。

## 数据

```ts
type AgentHostMarkProps = {host: AgentHostView};
type AgentHostView = {key: string; label: string; icon: Exclude<AgentResolvedIcon, {kind: "initial"}>};
```

根元素是 `role="img"`，带 `data-session-host="<key>"`。

## 状态

品牌图取不到时换成通用的终端图标，格子不空着；图标地址换了再取。

## 不支持

- 不判断由谁托管：宿主按列表里已有的数据给，画这一枚不该启动任何引擎。

## 隐藏通道理由

`state:local`：这张品牌图取失败过没有。
