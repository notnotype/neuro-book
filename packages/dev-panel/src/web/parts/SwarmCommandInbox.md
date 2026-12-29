---
标签: ["state:local"]
---

# SwarmCommandInbox

蜂群总控台贴底居中的唯一纸墨毛玻璃悬浮指挥条（R2 定稿 S09 部件）：支持 `⌘K / Ctrl+K` 一键聚焦、自动跟随当前检视代理或切回全局总调度、`Enter` 发送指令并原地柔和回执，以及向上展开「发送对象菜单」与「最近指令与收件回执」轻浮层。

## 布局

固定贴底居中（`bottom: 14px`，宽 `min(820px, calc(100vw - 28px))`），主条高 `46px`，采用光学毛玻璃（`--glass-bg` + `--overlay-blur` + `--glass-rim` + `--shadow-float`）与 `--radius-dialog` 圆角：
- 左侧：当前绑定目标选择胶囊（打开检视抽屉时自动跟随该节点，旁附「切回全局」快捷按钮；点击向上展开全部节点目标菜单）。
- 中间：单行透明指令输入框 + 预挂载的 `role="status"` 原地回执文字槽（零宽度跳动、不抢焦点）。
- 右侧：针对当前绑定目标的快捷「暂停/恢复」按钮（窄于 `720px` 自动收起文字仅留图标）、带等宽计数的「回执」按钮（向上展开最近指令收件记录与可折叠账本审计事件流水）、「发送」按钮。

## 交互

- 按 `Enter` 或点「发送」发出 `send-feedback({targetNodeId, message})`；**仅在宿主收到后端 `202` 确认并递增 `draftResetTick` 后才清空草稿**，失败时保留草稿并在原地状态槽提示原因。
- 点击目标胶囊或回执按钮发出 `toggle-popover("cmdTarget" | "receipts")`。
- 从目标菜单手动选节点发出 `pick-target(targetId, true)`；点「切回全局」发出 `pick-target("global", false)`。
- 点击快捷暂停/恢复按钮：绑定单节点时发出 `node-pause` / `node-resume`，绑定全局时发出 `toggle-global-pause`。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";

interface SwarmCommandInboxProps {
    data: SwarmApiStateData;
    targetId: string; // "global" 或具体 nodeId
    openPopover: "pulse" | "cr" | "receipts" | "cmdTarget" | null;
    canWrite: boolean;
    disabledReason?: string | null;
    submitting: boolean;
    busyIntent?: string | null;
    draftResetTick: number;
    lastReceipt: {ok: boolean; text: string} | null;
}

interface SwarmCommandInboxEmits {
    (event: "toggle-popover", name: "receipts" | "cmdTarget"): void;
    (event: "pick-target", targetId: string, manualPin: boolean): void;
    (event: "send-feedback", payload: {targetNodeId: string | null; message: string}): void;
    (event: "toggle-global-pause"): void;
    (event: "node-pause", nodeId: string): void;
    (event: "node-resume", nodeId: string): void;
}
```

无插槽；`defineExpose({focusInput, blurInput, isInputFocused})` 供宿主响应 `⌘K / Ctrl+K` 与 `Esc`。

## 状态

- `state:local`：单行指令草稿文本、回执浮层内账本审计事件流折叠态。
- 向上展开的「回执」与「目标菜单」浮层使用 `--motion-fast` 与 `--ease-layout` 过渡 `opacity, transform`（`transform-origin: bottom center / bottom left`）；`prefers-reduced-motion: reduce` 下取消位移缩放仅保留淡入淡出。

## 不支持

- 不直接发网络请求或读写本地存储。
