---
标签: [state:local, state:inject, env:portal]
别名: ["知情格浮层", "Knowing cell popover"]
验证入口: SecretsPage
---

# KnowingCellPopover

“谁知道什么”矩阵的锚定编辑浮层（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 12 到 13）：点击角色知情格时就地记录或清除该角色对某条秘密的知情状态（`cell`）；点击“计划与决策”格时为该秘密新建揭示讲述，或钻入下一层挂接待定决策（`plan`）。

## 布局与交互

- 贴在触发格旁的 `Popover`（宽 320 像素，窄屏不超过视口留边）。顶部写出秘密名称（`cell` 另写角色名称）；遇到世界已变更（`stale`）时显示警告提示与“重新核对”按钮，遇到只读（`blockedReason`）时写出原因。
- `cell`（知情格）：
  - 若当前在具体章节位置且尚无初始记录，可选写入范围（记在当前章 / 记为最初就知道）；
  - 知情程度下拉（知道、信错了、怀疑、忘了、不知道）；选“信错了”时展开“他以为的是什么”；非“不知道”时可填得知方式、谁告诉的与备注；
  - 底部右侧为“取消”与“保存”，已有显式记录时左侧提供“清除记录”。
- `plan`（计划与决策格）：
  - 首屏直接展示主动作“新建揭示”表单（揭示章节、揭示方式、锚点说明与提交按钮），底部提供轻巧入口“挂接待定决策 ›”；
  - 点击入口钻入“挂接待定决策”子层，顶部显示“← 新建揭示 / 挂接待定决策”返回栏，下方填写待定问题、到期章与候选方案并新建挂接；点返回即退回主层，不平铺双页签横条。

## 数据

```ts
type KnowingPopoverTarget =
    | {readonly kind: "cell"; readonly row: SecretRow; readonly person: string}
    | {readonly kind: "plan"; readonly row: SecretRow};

type KnowingCellPopoverProps = {
    /** 浮层是否打开（受控）。 */
    open: boolean;
    /** 锚定触发元素。 */
    anchor: HTMLElement | null;
    /** 当前编辑的格子目标；关闭或未选时为 null。 */
    target: KnowingPopoverTarget | null;
    /** 打开时刻绑定的读取快照。 */
    snapshot: PopoverSnapshot | null;
    /** 打开后世界是否已发生外部变更。 */
    stale: boolean;
    /** 只读或禁写原因；空串为可写。 */
    blockedReason: string;
    /** 当前读取位置。 */
    position: ReadPosition;
    /** 当前世界线 id。 */
    line: string;
    /** 章节列表。 */
    chapters: readonly ChapterItem[];
    /** 章节序号索引。 */
    chapterIndex: ChapterIndex;
    /** 可选人物列表（“谁告诉的”候选）。 */
    candidates: readonly {readonly id: string; readonly name: string}[];
    /** 条目名称字典。 */
    names: Readonly<Record<string, AuthorName>>;
    /** canon 读取服务（明面传入）。 */
    reads: CanonReads;
    /** 剧情作者接口客户端（明面传入）。 */
    client: PlotAuthorClient;
};

type KnowingCellPopoverEmits = {
    /** 请求打开或关闭浮层。 */
    (event: "update:open", value: boolean): void;
    /** 保存进行中状态变化，供宿主在提交期间锁定关闭。 */
    (event: "saving", value: boolean): void;
    /** 用户点击“重新核对”刷新快照基线。 */
    (event: "recheck"): void;
};
```

没有插槽、没有 expose，不向浮层外透传额外属性。

## 状态

- 打开与收起消费 `Popover` 统一入退场动效；`plan` 主层与“挂接待定决策”子层切换在浮层内部就地换层，入口与返回按钮悬停底色走 `--overlay-item-active` 与 `--motion-fast`。
- `cell` 打开后先读取该角色在当前位置的显式知情行，未读完前显示读取提示并禁用保存，避免把修改已有行误判为新增行。
- 保存失败时原因显示在表单底部固定 `role="alert"` 区域。

## 不支持

- 不在同一个浮层里批量编辑多个角色或多条秘密；不直接编辑已有待定决策的结论（去“待定与约束”页处理）。

## 隐藏通道理由

- `env:portal`：经 nb-ui `Popover` 传送至文档浮层容器（目标不存在时退回 `document.body`）。
- `state:inject`：经 `usePlotText()` 读取宿主注入的界面文字端口。
- `state:local`：持有当前表单草稿、`plan` 所在子层、显式行读取结果、保存中状态与错误文本，关闭或切换目标即重置。
