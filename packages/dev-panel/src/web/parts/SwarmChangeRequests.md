---
标签: []
---

# SwarmChangeRequests

蜂群变更提案与原语申购审批区：展示当前已登记的 `agent_primitive_request`（缺件申购）、`agent_scope_rfc`（恒为 0 费的范围提案）及 `owner_feature` / `owner_core` 提案，每条卡片展示影响范围、预计席次与拓扑版本（完整摘要收进悬停提示），按变更状态机提供「批准 / 暂缓 / 拒绝」操作并在预挂载 `role="status"` 区域呈现说人话回执。

## 布局

单表面容器内以发丝横线分隔每条提案行（无套娃卡片墙、无左侧装饰色条），右侧放置动作按钮组（使用 `secondary` / `subtle` 避免同屏堆叠多颗主色按钮）与预挂载状态提示；390px 窄屏时按钮组折到下一行，不产生横向溢出。

## 交互

- 点「批准 / 暂缓 / 拒绝」分别发出 `decide` 事件，由宿主绑定当前 `baseTopologyRevision` 与 `payloadDigest` 后走正式意图（`approve_change` / `defer_change` / `reject_change`）提交至 `POST /api/swarm/:workId/command`。
- 处于 `submitted` 或 `auditDecision === "pending"` 等尚未就绪的提案自动禁用「批准」并在同行交代原因（如「待 C-Audit 验重与系统试算」）。
- 同一提案提交在途、已收到本轮收件回执或收件箱已存在未决审批指令时禁用重复操作并显示「已收件待处理」。
- 断线或只读待命不可写时禁用操作按钮并说明停用原因。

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
}
```

无插槽与 expose；attrs 落到根节点。

## 状态

- 审批中：对应提案行的全部操作按钮禁用防连发，被点击按钮进入 `loading`，外框宽度不跳动。
- 终态（`applied`、`rejected`、`approved`、`approved_promoted`、`deferred_to_backlog`）禁用全部决策按钮。
- 空态：无变更提案时提示“暂无待审变更或原语申购”，不渲染空表格。

## 不支持

- 不直接调用审批接口或直接修改拓扑文件；所有写操作交由宿主走受限命令收件箱。
