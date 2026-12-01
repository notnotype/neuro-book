---
标签: [state:local, state:inject]
标题: 审批模式控件
别名: ["审批模式", "Approval mode"]
---

# ApprovalModeControl

别处（“Bot”页的“审批模式”一行）选一个会话的审批模式的控件（[`agent/conversation.md`](../../../../../../../docs/specs/agent/conversation.md) 输出 67）：长得像设置页的下拉框，点开是与对话输入框的审批模式菜单同一份四档列表，每档两行，名字下面是说明。它只管呈现与发出选择；读会话、跟着帧更新、写入与失败还原由 `approval-mode-control.ts` 的宿主做，宿主经服务 `approvalModeControlKey` 交给别的插件。与输入框工具栏上的审批模式小块不同，它占满所在的控件列，停用时在下面写出原因。

## 布局

一列两块：上面是触发器，占满父容器给的宽度，左边是当前一档的图标与名字（单行，放不下截断），右边是下拉箭头；下面是停用原因，只在停用时展开，弱化色的小字，长了换行；收起时不占高度，与触发器的间距随它一起收掉。菜单浮层不窄于 280px，每项第一行名字、第二行说明，说明长了换行（菜单最宽 320px）。`390×844` 下结构不变，触发器随父容器变窄，菜单按碰撞规则收进视口。

## 交互

- 点触发器或在它上面按 Enter、空格、下方向键打开菜单；菜单里的键盘漫游、Esc 关闭与焦点还给触发器由 `DropdownMenu` 负责。
- 选一档发出 `select(key)`；选的就是当前一档也照发，由宿主判断要不要写。
- 停用（`reason` 非空）或读取中（`loading`）时触发器不可操作；停用时触发器经 `aria-describedby` 指向原因。
- 触发器的可读名字是“审批模式”加当前一档，分隔符随语言（文案键 `approvalControl.named`）。
- 原因所在的区域一直挂着、带 `role="status"`：开着时会话变成只读，读屏会播报原因（停用的触发器不在 Tab 顺序里，`aria-describedby` 只在聚焦时读）。

## 数据

```ts
/** 一档，文字已按当前语言翻好（approval-mode-control.ts）。 */
interface ApprovalModeOptionView {
    key: string;
    label: string;
    description: string;
    /** i-lucide-* 图标 class。 */
    icon: string;
    /** 全部放行：选中时触发器的图标与名字是警告色，菜单里这一项同样。 */
    danger: boolean;
}

type Props = {
    /** 四档，按菜单顺序；必填。 */
    options: readonly ApprovalModeOptionView[];
    /** 当前一档的 key；受控。null 表示还没读到或打不开，触发器只写“审批模式”。 */
    value: string | null;
    /** 第一次读取中：触发器停用并写“正在读取”；默认 false。 */
    loading?: boolean;
    /** 有一次写入还没定：根带 `aria-busy="true"`，停留超过 1 秒时名字后面出现转圈；默认 false。 */
    writing?: boolean;
    /** 停用的原因（已翻好）；非空时停用并显示在下面；默认 null。 */
    reason?: string | null;
};

type Emits = {
    /** 选了一档。 */
    (event: "select", key: string): void;
};
```

没有 slots，没有 expose；不声明的属性（`class`、`data-*`）按 Vue 默认落到根节点。

可观察的属性：根节点 `data-approval-mode-control`，带 `data-state="loading|ready|disabled"` 与写入中的 `aria-busy`；触发器 `data-approval-mode-trigger`；菜单项是 `menuitemradio`，当前一档 `aria-checked="true"`；根节点里的 `role="status"` 区域一直在，原因 `data-approval-mode-reason` 在它里面、只在停用时有。

## 状态

- **就绪**：触发器显示当前一档；选了之后宿主立即换成这次选的（回执之前），所以名字的更替不过渡，下一帧就是新的值。
- **写入中**：触发器照常可点，可以再选；转圈在写入超过 1 秒后才淡入（`--motion-base`，延迟 1 秒的动画，不用定时器），常见的几十毫秒的写入不闪。
- **读取中**：触发器停用，写“正在读取”。
- **停用**（会话只读、日志损坏、打不开）：触发器停用、名字照旧是会话里的值（打不开时是“审批模式”），下面的原因用 nb-ui `Collapsible` 展开与收起（高度与透明度一起过渡，`--motion-move`、`--ease-layout`），下面的内容跟着平滑移动、不跳；收起的过渡里仍显示最后一句原因。原因的文字换了不过渡。
- **失败还原**：宿主把值换回会话里的实际值，失败经设置窗口的通知说明，本组件不另显示。
- 空数据：`options` 总是四档，没有空态。

## 不支持

- 不读会话、不写设置、不发通知；这些都在宿主。
- 不提供“跟随默认”：会话的审批模式总有一个值；Profile 的初值在 Profile 页改。

## 隐藏通道理由

- `state:local`：原因一行的 id（`useId`），以及收起过渡里留着的最后一句原因。
- `state:inject`：经 `useAgentPageText()` 取“审批模式”“正在读取”两句与无障碍名称的格式；嵌在别的插件的页面里时，宿主窗口的翻译端口已登记本插件的目录。
