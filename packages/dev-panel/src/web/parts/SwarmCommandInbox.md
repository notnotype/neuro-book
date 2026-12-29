---
标签: ["state:local"]
---

# SwarmCommandInbox

主人随时插嘴与命令收件箱组件：允许针对当前选中节点或全局 L0 快速留一句话（`feedback`），或一键暂停/恢复当前节点；下方实时展示持久化的命令收件箱回执列表（`accepted → routed → applied / rejected / stale`）。

## 布局

单表面内上下两段由发丝线分隔：上段为作用域选择（`ViewSwitch`：固定标签「当前节点」与「全局 L0」，切节点宽度零跳变）、输入区、发送按钮与快捷暂停/恢复；下段为最近命令收件列表（指令编号收进悬停提示）与可折叠审计事件流。390px 窄屏单列排开。

## 交互

- 填完留言点「发送指令」或按 `Ctrl/⌘ + Enter` 发出 `send-feedback({targetNodeId, message})`；**仅在宿主确认提交成功并递增 `draftResetTick` 后才清空草稿**，失败时保留草稿便于重试。
- 点「暂停该节点 / 恢复该节点」发出对应控制事件，提交在途进入 `loading` 并防连发。
- 收件结果通过预挂载的 `role="status"` 区域播报，不抢焦点。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";

interface SwarmCommandInboxProps {
    data: SwarmApiStateData;
    selectedNodeId: string | null;
    canWrite: boolean;
    disabledReason?: string | null;
    submitting: boolean;
    busyIntent?: string | null;
    draftResetTick: number;
    lastReceipt: {ok: boolean; text: string} | null;
}

interface SwarmCommandInboxEmits {
    (event: "send-feedback", payload: {targetNodeId: string | null; message: string}): void;
    (event: "node-pause", nodeId: string): void;
    (event: "node-resume", nodeId: string): void;
}
```

无插槽与 expose；attrs 落到根节点。

## 状态

- `state:local`：留言草稿文本、目标作用域（当前节点或全局）、审计事件折叠态。
- 无命令记录时显示简洁空态说明；裸文字开关按钮挂载 `.nbdev-hit` 保障 ≥ 24×24 热区。

## 不支持

- 不直接发网络请求；所有命令均交由宿主统一走 `POST /api/swarm/:workId/command`。
