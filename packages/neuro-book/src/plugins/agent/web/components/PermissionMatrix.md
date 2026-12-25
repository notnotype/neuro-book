---
标签: [state:local, state:inject]
别名: ["审批矩阵", "Permission Matrix"]
---

# PermissionMatrix

“动手前先问”页左边的表：Agent 会做的八类事各一行，三列是直接做、先问我、不许，一条线标出审批模式松到哪里（[`agent/permissions.md`](../../../../../../../docs/specs/agent/permissions.md) 输出 22）。哪类事由哪些工具做、现在是哪一格由 `permission-deeds.ts` 算，它只画与发事件。

## 布局

表头 34px，每行至少 41px，三列各 70px，类名占其余的宽度，放不下时折行、不截断。线占 30px，画在“要问”的第一行上面，线以下的行整体往下让出这一截。每行的圆点停在当前那一格，换格时滑过去。按哪里写来分的两类（自己的草稿、改你的设置）改不了：圆点画成锁，没有单选。

## 交互

- 拖线、或焦点在线上按上下键换审批模式：拖着时发 `drag`，松手发 `drop`；拖动被系统打断时发 `drag` 带 null，调用方回到原来那一档。
- 点一格、或在一行里用左右键：发 `choose`。全部放行时“先问我”不起作用，那一列挑不了。
- 单独定过的行，类名后面有“还原”，点了发 `reset`。两行命令共用一条规则，只在前一行标。
- 点一行、焦点进一行：发 `select`，调用方在右边举这一类的例子。

## 数据

```ts
type Props = {
    mode: ApprovalMode;
    rules: readonly Rule[];
    /** 这本书自己的规则：只能让结果更严。 */
    projectRules: readonly Rule[];
    disabled: boolean;
    /** 右边正在举例的那一类。 */
    selected: DeedId;
};
type Emits = {
    select: [deed: DeedId];
    choose: [deed: Deed, action: RuleAction];
    reset: [deed: Deed];
    drag: [mode: ApprovalMode | null];
    drop: [mode: ApprovalMode];
};
```

根带 `data-permission-matrix`；线 `data-permission-line`；每行 `data-permission-deed`（类的 id），另有 `data-action`（现在是哪一格）；一格 `data-permission-choice`；还原 `data-permission-reset`。

## 隐藏通道理由

- `state:local`：线是不是正被拖着，只活到松手。
- `state:inject`：经 `useAgentPageText()` 取宿主注入的翻译端口，文字在 `nbook.agent` 的 `permissions.*`。
