---
标签: [state:local, env:portal, env:timer]
别名: ["树拖影", "拖影胶囊", "Tree Drag Ghost"]
---

# TreeDragGhost

树形组件共用的指针跟随拖影胶囊与读屏实时播报层（[`ui/virtual-tree.md`](../../../../docs/specs/ui/virtual-tree.md)）：供等高虚拟树 `VirtualTree` 与变高流式树（如章节目录 `ChaptersView`）共用同一份拖影浮层、取消飞回过渡与无障碍落点播报。

## 布局

通过 `Teleport` 渲染到 `body`，脱离侧栏或面板容器的 `overflow` 裁切、`isolation` 层叠上下文与 `backdrop-filter` 包含块：

- **拖影胶囊**（`[data-tree-drag-ghost]`）：固定定位在指针右下方（`left = point.x + 12px`、`top = point.y + 4px`），最大宽度 `260px`，单行截断，主文案（`what`，计数采用 `tabular-nums`）加可选落点副文案（`action`，`[data-tree-drag-action]`）。带 `pointer-events: none` 与 `data-drag-feedback`，不遮挡指针命中检测。
- **取消飞回胶囊**（`[data-tree-drag-return]`）：拖动取消或落在无动作处时，从松手位置平滑飞回首个源行位置再淡出卸载。
- **实时播报区**（`[data-tree-drop-live]`）：常驻挂载的 `1×1` 视觉隐藏区（`aria-live="polite"`、`aria-atomic="true"`），拖动进行中同步播报当前落点动作文字。

`390×844` 窄屏下胶囊同样维持 `max-width: 260px` 单行省略截断，不产生页面溢出。

## 交互

纯被动反馈浮层，不接收指针与键盘焦点（胶囊 `aria-hidden="true"`，焦点始终留在宿主树根元素）。宿主在拖动取消或空放收场时调用暴露的 `flyBack` 触发回飞过渡。

## 数据

```ts
export interface TreeDragReturnInput {
    /** 松手或取消时的指针视口坐标。 */
    readonly from: {readonly x: number; readonly y: number};
    /** 首个源行的飞回目标视口坐标（拖影左上角）；源行不在渲染范围内时传 null 原地淡出。 */
    readonly to: {readonly x: number; readonly y: number} | null;
    /** 飞回胶囊显示的主文案；空串时不播放。 */
    readonly what: string;
    /** 读取主题动效时长令牌的元素；缺省读 `document.documentElement`。 */
    readonly motionRoot?: Element | null;
}

type Props = {
    /** 当前指针视口坐标；未拖动时为 null。 */
    point: {readonly x: number; readonly y: number} | null;
    /** 被拖对象主文案（如单项名或“移动 N 章”）；空串时不画胶囊。 */
    what: string;
    /** 当前落点动作副文案与读屏播报文字；默认 ""。 */
    action?: string;
    /** 是否处于拖动会话中（控制播报区输出）；默认跟随 `point !== null`。 */
    active?: boolean;
};
```

- 无 emits，无 slots；attrs 不透传（根为 `Teleport`）。
- expose `flyBack(input: TreeDragReturnInput): void`。

## 状态

- **常态（未拖动）**：不渲染拖影胶囊；隐藏的 `aria-live` 播报区保持挂载且内容为空串，确保起拖后读屏可靠播报首次落点变化。
- **起拖入场**：胶囊从 `opacity: 0; transform: scale(0.96)` 过渡至原尺寸（时长 `--motion-fast`，缓动 `--ease-layout`）。
- **跟随指针**：坐标逐帧直接绑定 `left` / `top`，不加位移动画以免滞后跟手。
- **取消飞回**：`left`、`top` 按 `--motion-move`、`--ease-layout` 移回目标行，`opacity` 延后 `--motion-base` 按 `--motion-fast` 淡出（飞回期间挂 `data-flying`），结束后卸载。
- **减少动态效果**（`prefers-reduced-motion: reduce`）：`--motion-move` 为 `0` 时不播放飞回位移动画，起拖只淡入不缩放。

## 不支持

不负责拖动手势捕获与落点规则计算（分别由 `@notnotype/nb-layout/vue` 的 `useDragSession` 与宿主树负责）。

## 隐藏通道理由

- `state:local`：持有取消飞回胶囊的临时坐标与飞行阶段标记，动画结束或卸载即销毁。
- `env:portal`：传送到 `body`，使用视口坐标跟随指针并避开宿主容器裁切。
- `env:timer`：飞回过渡结束卸载计时器，组件卸载时清理。
