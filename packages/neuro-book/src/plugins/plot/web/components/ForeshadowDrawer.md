---
标签: [state:local, state:inject, env:portal]
别名: ["伏笔编辑抽屉", "Foreshadowing drawer"]
验证入口: ForeshadowBoard
---

# ForeshadowDrawer

伏笔脉络轴的右侧悬浮编辑抽屉（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 11）。

## 布局与交互

- nb-ui `SidePanel` 的悬浮外观：四周留 12 像素，宽恒定 468 像素（窄屏不超过可用宽度），只用位移滑出，左边的脉络轴不让宽。背衬由宿主画，抽屉只管自己。
- 头：名字（单行截断）、一行“重要程度 · 种类 · 到哪一步”、收起按钮，不摆顶栏分段条，高度恒定。
- 首屏默认展示“伏笔属性”，顶部带一张两行入口卡“节点编排 N ›”（副行写出已排与计划节点摘要，节点草稿有未保存修改时带状态圆点）；点入切换到“节点编排”子层，子层顶部显示“← 伏笔属性 / 节点编排 N”返回头；从脉络轴点珠子打开时直接进入“节点编排”子层并选中该节点。
- 伏笔属性：名字；种类（下拉）与重要程度（`ChoiceGroup`：主线、支线、细节）一行；追踪意图（`Switch`“持续追踪”，语义等价 `!draft.dropped`）与参考间隔（数字框，空着是不提醒）一行；答案知识点（下拉）；敏感物件（芯片加可搜的下拉）；一般关联（每条一行：名字、说明输入框、去掉，下面可搜的下拉添加）。
- 节点编排：节点按章排成一排小胶囊（打算写的虚线描边），末尾“新建节点”；选中一个后下面是它的表单。新节点先用 `ChoiceGroup` 选挂在哪（选章新建一拍，或挂在已有的拍：再选拍与讲述；无章或该章无拍时对应项停用并悬停写明原因）；章（数字框；已写进正文的不能换章，说明写在字段下）、角色、写手提示；已有节点下面“到这一章”与“删除节点”。悬念答案派生的节点只读，写原因，源是条目时给“打开源条目”。
- 脚：左“删除伏笔”（确认框写明条目进回收、可在条目页恢复），右“取消”“保存”；中间是失败原因的播报区（`role="alert"`），不挤动按钮。
- 保存：先写改过的属性，再写节点（新建或改），都成功后收起。新节点只在点了“新建节点”或动过它的字段后才建，只改属性不会顺手建一个。
- 收起（收起按钮、取消、背衬、Esc）时有没保存的改动先问“放弃没保存的修改？”；保存进行中不收。

## 数据

```ts
type ForeshadowDrawerProps = {
    open: boolean;
    row: AuthorLedgerRow | null;
    /** 打开时先选中的节点（点珠子打开时给）。 */
    focusNode?: AuthorLedgerNode | null;
    names: Readonly<Record<string, AuthorName>>;
    chapters: readonly ChapterItem[];
    entries: readonly EntryOption[];
    blockedReason?: string;
    stale?: boolean;
    baseVersion?: number | null;
    writer: ForeshadowWriter;
};

type ForeshadowDrawerEmits = {
    (event: "update:open", value: boolean): void;
    (event: "open-entry", id: string): void;
    (event: "open-chapter", chapter: string): void;
    /** 收起完成、焦点已放出。 */
    (event: "closed"): void;
};

/** expose：宿主的背衬点击时调，走同一条“有改动先问”的路。 */
interface ForeshadowDrawerExpose {
    requestClose(): void;
}
```

## 状态

- 滑入滑出归 `SidePanel`（减弱动效时即刻出现与消失）。属性主层与节点编排子层之间用 `v-show` 保活未保存输入与滚动状态，切层时对进入层执行 `playContentEnter` 轻渐显，抽屉外框与头尾高度不动。
- 不能写：顶上一行写原因，所有字段停用，不出“删除伏笔”“新建节点”。
- 打开以后世界变过（`stale`）：顶上一行警告色提示，保存照常（节点的写入出队时按最新对象重建）。

## 隐藏通道理由

- `env:portal`：抽屉经 nb-ui `SidePanel` 传送（目标同它），确认框经 `AlertDialog` 传送。
- `state:inject`：界面文字经注入的文字端口取。
- `state:local`：属性与节点的草稿、所在分页、进行中与失败原因。
