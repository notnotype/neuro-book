---
标签: []
---

# SwarmChangeRequests

蜂群总控台顶栏右锚定的「原语申购与变更审批」双分组光学毛玻璃轻浮层（R2 定稿 S06 部件）：把待主人拍板的就绪提案与尚待独立审计验重/已处理的提案清晰分组，零遮挡主泳道文档流。

## 布局

固定锚定于顶栏右下方（宽 `min(490px, calc(100vw - 28px))`），顶部为衬线标题与待批/查重计数摘要；正文为带 `relative` 的单层纵向滚动区（`max-h-[64vh]`），按状态自动分为「待你拍板」与「待独立审计验重 / 已处理」两组宣纸卡片，无左侧装饰色条，无多颗实心主按钮堆叠。

## 交互

- 点击卡片上的来源节点/战队按钮发出 `inspect-node(nodeId)`，收起浮层并滑出对应节点的实景检视抽屉。
- 点击「批准 / 暂缓 / 拒绝」发出 `decide` 事件，由宿主携带 `{requestId, action, baseTopologyRevision, payloadDigest, title}` 提交至隔离命令收件箱。
- 处于 `submitted` 或 `auditDecision === "pending"` 等尚未通过独立审计验重与试算的提案原生禁用「批准」，并在按钮下方常驻写出人话原因（通过 `aria-describedby` 关联）。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";

export type ChangeDecisionReceipt = {
    status: "ok" | "conflict" | "error";
    httpStatus: number;
    message: string;
};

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

- 浮层开合使用 `--motion-fast` 与 `--ease-layout` 过渡 `opacity, transform`（`transform-origin: top right`）；`prefers-reduced-motion: reduce` 下收掉缩放仅保留淡入淡出。
- 每张提案卡底部预挂 `role="status"` 状态行，审批中锁定同行按钮防连发，收到回执或 `409` 冲突时原地播报，不改变外框宽度。
- 空态：当前无任何变更提案时显示简洁空态说明。

## 不支持

- 不直接调用审批 HTTP 接口或修改拓扑文件。
