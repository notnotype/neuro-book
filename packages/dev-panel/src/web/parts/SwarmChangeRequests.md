---
标签: []
---

# SwarmChangeRequests

蜂群页右上角的「组件与范围变更申请」浮层，只读：列出每条组件补充与范围变更申请走到哪一步，分“待你拍板”与“待核对 / 已处理”两组。面板没有接手执行的进程，所以不放批准、暂缓、拒绝。

## 布局

相对主舞台内容容器右上角锚定（`position: absolute; top: 8px; right: 14px`，宽 `min(490px, calc(100% - 24px))`，永远位于主浮岛 44px 岛头与控制细带下方，窄屏零遮挡），关闭态绑定 `:inert="!open || undefined"` 阻止不可见状态下的键盘聚焦；顶部为衬线标题与待批/查重计数摘要；正文为带 `relative` 的单层纵向滚动区（`max-h-[64vh]`），按状态自动分为「待你拍板」与「待独立审计验重 / 已处理」两组卡片。

## 交互

- 点击卡片上的来源节点/战队按钮发出 `inspect-node(nodeId)`，收起浮层并滑出对应节点的实景检视抽屉。
- 没过审计验重的写还差哪一步；账本里已经收下决定的写收下了什么。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";

interface SwarmChangeRequestsProps {
    data: SwarmApiStateData;
    open: boolean;
}

interface SwarmChangeRequestsEmits {
    (event: "inspect-node", nodeId: string): void;
}
```

无插槽与 expose；未声明 attrs 落到根 `<section>`。

## 状态

状态转移与动效合同（对接 `packages/nb-ui/docs/design-language.md`「状态切换总表」）：

| 状态轴 | From → To | 触发 | 动或 0ms | 属性与令牌 | 减弱动效时 |
|---|---|---|---|---|---|
| 申购轻浮层开合 | `closed ↔ open` | 点击顶栏「原语申购」胶囊 / `Esc` / 外部点击 | `--motion-fast` + `--ease-layout` | `opacity, transform`（`transform-origin: top right`），关闭态置 `inert` | `transform: none`，仅保留 `opacity` |
| 后台轮询列表同步 | `rev N → rev N+1` | 5s 轮询 | `0ms` | 数据原地更新，保留当前滚动位置与焦点 | `0ms` |

- 空态：当前无任何变更提案时显示简洁空态说明。

## 不支持

- 不直接调用审批 HTTP 接口或修改拓扑文件。
