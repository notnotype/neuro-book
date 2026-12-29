---
标签: []
---

# SwarmChangeRequests

蜂群变更提案与原语申购审批区：展示当前已登记的 `agent_primitive_request`（缺件申购）、`agent_scope_rfc`（恒为 0 费的范围提案）及 `owner_feature` / `owner_core` 提案，每条卡片展示影响范围、预计席次、绑定的 `baseTopologyRevision` 与 `payloadDigest`，提供“批准 / 暂缓 / 拒绝”操作并回显真实 HTTP 收件状态（`202 已收件` 或 `409 冲突/过期`）。

## 布局

单表面容器内以发丝横线分隔每条提案行（无套娃卡片墙、无左侧装饰色条），右侧放置动作按钮组与实收状态提示；390px 窄屏时按钮组折到下一行，不产生横向溢出。

## 交互

- 点“批准 / 暂缓 / 拒绝”分别发出 `decide` 事件，由宿主绑定当前 `baseTopologyRevision` 与 `payloadDigest` 后提交至 `POST /api/swarm/:workId/command`。
- 断线或只读待命不可写时禁用操作按钮并提示原因。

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

- 审批中：对应提案按钮进入 `loading`，外框宽度不跳动。
- 空态：无变更提案时提示“暂无待审变更或原语申购”，不渲染空表格。

## 不支持

- 不直接调用审批接口或直接修改拓扑文件；所有写操作交由宿主走受限命令收件箱。
