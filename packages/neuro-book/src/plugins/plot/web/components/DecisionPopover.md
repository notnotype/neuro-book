---
标签: [state:local, state:inject, env:portal]
别名: ["待定处理浮层", "Decision action popover"]
验证入口: DecisionsPage
---

# DecisionPopover

「待定与约束」行的锚定处理浮层（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 14 到 15；[`canon/revisions.md`](../../../../../../../docs/specs/canon/revisions.md) 输出 21）：处理待定问题（拍板定稿、编辑问题、放弃）或已定/已结束决策（修改约束、新决策取代、重开为待定）。

## 布局与交互

- 贴在触发按钮旁的 `Popover`（宽 380 像素，窄屏不超过视口留边）。顶部展示决策编号与问题标题；世界已变更（`stale`）时提示“重新核对”，只读时展示原因。
- 首屏不平铺多套动作分段条，而是按触发按钮指定的 `initialAction`（未给时取该状态的首个动作）直接展示主动作表单；该状态下其余可用动作收在浮层底部的轻巧子层入口（如“修改问题 ›”“放弃 ›”或“新决策取代 ›”“重开为待定 ›”）。
- 点击任一次级动作钻入子层，顶部显示“← 主动作 / 当前动作”返回栏，点击返回即可一键回到首屏主动作。
- 除自由编辑待定问题（`edit-pending`）外，其余受保护状态转换均须勾选写明本次具体后果的确认框，提交时携带 `authorConfirm: {previewVersion}` 由宿主签发。

## 数据

```ts
type DecisionAction = "edit-pending" | "decide" | "drop" | "edit-decided" | "reopen" | "supersede";

interface DecisionPopoverTarget {
    readonly item: AuthorDecisionItem;
    readonly initialAction?: DecisionAction;
}

type DecisionPopoverProps = {
    /** 浮层是否打开（受控）。 */
    open: boolean;
    /** 锚定触发元素。 */
    anchor: HTMLElement | null;
    /** 当前处理的决策项及初始主动作；未打开时为 null。 */
    target: DecisionPopoverTarget | null;
    /** 打开时刻绑定的世界快照。 */
    snapshot: PopoverSnapshot | null;
    /** 打开后世界是否发生外部漂移。 */
    stale: boolean;
    /** 只读或禁写原因；空串为可写。 */
    blockedReason: string;
    /** 章节列表（供到期章下拉选择）。 */
    chapters: readonly ChapterItem[];
    /** canon 读取服务（明面传入）。 */
    reads: CanonReads;
    /** 剧情作者接口客户端（明面传入）。 */
    client: PlotAuthorClient;
};

type DecisionPopoverEmits = {
    /** 请求打开或关闭浮层。 */
    (event: "update:open", value: boolean): void;
    /** 保存进行中状态变化。 */
    (event: "saving", value: boolean): void;
    /** 用户点击“重新核对”更新快照。 */
    (event: "recheck"): void;
};
```

没有插槽、没有 expose，不透传额外属性。

## 状态

- 浮层开关消费 `Popover` 入退场动效；首屏主动作与次级动作子层切换就地完成，子层入口与返回按钮悬停色走 `--overlay-item-active` 与 `--motion-fast`。
- 未勾选确认框、只读或快照过期时提交按钮停用，并在外层包裹元素上提供明确原因提示；提交失败在底部 `role="alert"` 播报，遇到版本冲突或签名过期时自动复位确认勾选并提示重新核对。

## 不支持

- 不直接改写决策记录的 `source` 字段（由内核在验签后写入）；不支持跨多条决策批量拍板。

## 隐藏通道理由

- `env:portal`：经 nb-ui `Popover` 传送至文档浮层容器（目标缺失时退回 `document.body`）。
- `state:inject`：经 `usePlotText()` 读取宿主注入的界面文字端口。
- `state:local`：持有当前首屏主动作、当前激活子层动作、各字段草稿、作者确认勾选态、保存中与错误信息。
