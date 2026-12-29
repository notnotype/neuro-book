---
标签: ["state:local"]
---

# SwarmCommandInbox

蜂群总控台贴底居中的唯一纸墨毛玻璃悬浮指挥条（R2 定稿 S09 部件，承载于 `S01` 主浮岛舞台底部）：支持 `⌘. / Ctrl+.`（及 `⌘J`）一键聚焦（与全局搜索 `⌘K / Ctrl+K` 完全解耦零冲突）、自动跟随当前检视代理或切回全局总调度、`Enter` 发送指令并原地柔和回执，以及向上展开「发送对象菜单」与「最近指令与收件回执」轻浮层。

## 布局

相对主舞台内容容器贴底居中（`position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%)`，宽 `min(760px, calc(100% - 24px))`，展开 `260px` 次浮岛时自动按主舞台水平居中），主条高 `46px`，采用光学毛玻璃（`--glass-bg` + `--overlay-blur` + `--glass-rim` + `--shadow-float`）与 `--radius-dialog` 圆角；所有动作控件统一复用 `nb-ui` `Button`（主浮岛窄于 `520px` 时紧凑收纳标签防 `390px` 窄屏溢出）：
- 左侧：当前绑定目标选择胶囊（打开检视抽屉时自动跟随该节点，旁附「切回全局」快捷按钮；点击向上展开全部节点目标菜单，菜单宽 `min(304px, calc(100vw - 28px))`，关闭态置 `inert`）。
- 中间：单行透明指令输入框（只读待命或断线态置 `readonly` 与 `aria-disabled="true"`，既阻止误输入又允许 `⌘. / Ctrl+.` 聚焦朗读只读原因）+ 预挂载的 `role="status"` 原地回执文字槽（零宽度跳动、不抢焦点）。
- 右侧：针对当前绑定目标的快捷「暂停/恢复」按钮（窄于 `720px` 自动收起文字仅留图标）、带等宽计数的「回执」按钮（向上展开最近指令收件记录与可折叠账本审计事件流水，关闭态置 `inert`）、「发送」按钮。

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

无插槽；`defineExpose({focusInput, blurInput, isInputFocused})` 供宿主响应 `⌘. / Ctrl+.`（及 `⌘J`）与 `Esc`。

## 状态

- `state:local`：单行指令草稿文本、回执浮层内账本审计事件流折叠态。

状态转移与动效合同（对接 `packages/nb-ui/docs/design-language.md`「状态切换总表」）：

| 状态轴 | From → To | 触发 | 动或 0ms | 属性与令牌 | 减弱动效时 |
|---|---|---|---|---|---|
| 向上浮层（目标菜单 / 回执） | `closed ↔ open` | 点击目标胶囊或回执按钮 / `Esc` / 外部点击 | `--motion-fast` + `--ease-layout` | `opacity, transform`（`transform-origin: bottom left / bottom center`），关闭态置 `inert` | `transform: none`，仅保留 `opacity` |
| 指令发送与回执播报 | `editing → submitting → 202 / err` | `Enter` 或点击「发送」 | `0ms` | 预挂 `role="status"` 原地更新回执文字；仅 `202` 后清空草稿，失败保留草稿 | `0ms` |
| 账本事件流折叠 | `collapsed ↔ expanded` | 点击「展开账本审计事件流水」 | `0ms` | 列表在浮层滚动容器内即时开合 | `0ms` |

## 不支持

- 不直接发网络请求或读写本地存储。
