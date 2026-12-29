---
标签: []
---

# SwarmChangeRequests

蜂群总控台顶栏右锚定的「原语申购与变更审批」双分组光学毛玻璃轻浮层（R2 定稿 S06 部件）：把待主人拍板的就绪提案与尚待独立审计验重/已处理的提案清晰分组，零遮挡主泳道文档流。

## 布局

相对主舞台内容容器右上角锚定（`position: absolute; top: 8px; right: 14px`，宽 `min(490px, calc(100% - 24px))`，永远位于主浮岛 44px 岛头与控制细带下方，窄屏零遮挡），关闭态绑定 `:inert="!open || undefined"` 阻止不可见状态下的键盘聚焦；顶部为衬线标题与待批/查重计数摘要；正文为带 `relative` 的单层纵向滚动区（`max-h-[64vh]`），按状态自动分为「待你拍板」与「待独立审计验重 / 已处理」两组宣纸卡片，动作按钮统一使用 `nb-ui` `Button`（`SWARM_BTN_APPROVE_SM` / `SWARM_BTN_PAPER_SM` / `variant="danger-ghost"`），无左侧装饰色条，无多颗实心主按钮堆叠。

## 交互

- 点击卡片上的来源节点/战队按钮发出 `inspect-node(nodeId)`，收起浮层并滑出对应节点的实景检视抽屉。
- 点击「批准 / 暂缓 / 拒绝」发出 `decide` 事件，由宿主携带 `{requestId, action, baseTopologyRevision, payloadDigest, title}` 提交至隔离命令收件箱。
- 处于 `submitted` 或 `auditDecision === "pending"` 等尚未通过独立审计验重与试算的提案原生禁用「批准」，并在按钮下方常驻写出人话原因（通过 `aria-describedby` 关联）。

## 数据

```ts
import type {ChangeDecisionReceipt, SwarmApiStateData} from "../host/swarm.js";

interface SwarmChangeRequestsProps {
    data: SwarmApiStateData;
    open: boolean;
    canDecide: boolean;
    disabledReason?: string | null;
    busyRequestId: string | null;
    receipts: Readonly<Record<string, ChangeDecisionReceipt>>;
}

interface SwarmChangeRequestsEmits {
    (event: "decide", payload: {
        requestId: string;
        action: "approve" | "defer" | "reject";
        baseTopologyRevision: number;
        payloadDigest: string;
        title: string;
    }): void;
    (event: "inspect-node", nodeId: string): void;
}
```

无插槽与 expose；未声明 attrs 落到根 `<section>`。

## 状态

状态转移与动效合同（对接 `packages/nb-ui/docs/design-language.md`「状态切换总表」）：

| 状态轴 | From → To | 触发 | 动或 0ms | 属性与令牌 | 减弱动效时 |
|---|---|---|---|---|---|
| 申购轻浮层开合 | `closed ↔ open` | 点击顶栏「原语申购」胶囊 / `Esc` / 外部点击 | `--motion-fast` + `--ease-layout` | `opacity, transform`（`transform-origin: top right`），关闭态置 `inert` | `transform: none`，仅保留 `opacity` |
| 拍板在途与收件回执 | `idle → busy → queued / conflict` | 点击批准/暂缓/拒绝或后端返回 `202 / 409` | `0ms` | 预挂 `role="status"` 原地更新并锁定同行已收件按钮（`findPendingChangeDecision`），零外框跳变 | `0ms` |
| 后台轮询列表同步 | `rev N → rev N+1` | 5s 轮询或写后 `forceFresh` | `0ms` | 数据原地更新，保留当前滚动位置与焦点 | `0ms` |

- 空态：当前无任何变更提案时显示简洁空态说明。

## 不支持

- 不直接调用审批 HTTP 接口或修改拓扑文件。
