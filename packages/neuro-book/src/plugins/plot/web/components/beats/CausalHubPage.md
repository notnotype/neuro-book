---
标签: [state:local, state:inject]
别名: ["因果景枢纽", "Causal Hub"]
---

# CausalHubPage

因果景的主画布（[`plot/causal-net.md`](../../../../../../../../docs/specs/plot/causal-net.md) 的“因果景的六个页签”）：一座岛，岛头左边六个页签、最右端流式承接场景动作“双视图”，下面是当前页签的页面。因果网编辑页载入的就是它；不在因果景里时只画 `CausalNetPage`，没有页签。

## 布局与交互

- 六页：`CausalNetPage`、`LedgerPage`、`SecretsPage`、`GoalsPage`、`DecisionsPage` 带 `hub`，`TimelinePage` 带 `lead`，工具画在各自的岛头里。
- 左侧为 `role="tablist"` 六个无底槽浮纸页签（因果网、伏笔轴、知情表、目标表、时间轴 + 轻呼吸细竖线 + 待定与约束）：选中项挂 `.nb-ui-plate`（沿用无灰边浮影样式，鼠标悬停其上不叠加未选中态的 6% 灰底），标签用 `.nb-ui-bold-stable` 预占粗体宽；“待定与约束”末尾挂等宽计数徽标（`0` 条时隐藏；有到期项时左侧加 `5×5px` 暖橙圆点），读屏名写“待定与约束，N 条待定”（有到期项追加“，含已到期项”）。支持左右方向键循环与 `Home` / `End` 到两端，`Enter` / `Space` 激活。
- 最右端通过 `useSceneStageActions(CAUSAL_SCENE_ID)` 认领并渲染 `<SceneActionStrip>`（“双视图”），宽度写进 `--hub-end-pad`。岛宽 `>= 860px` 时六页签、工具栏与带字“双视图”单行排开；`< 860px` 时六页签独立占第一行，工具栏与纯图标“双视图”占第二行。
- 第一次去到才挂上，之后保留实例。离开前台的页签加 `inert`，淡出结束后切为 `display: none` 移出布局与循环动画树；离场前保存内部滚动偏移并在切回时恢复，各页量尺寸忽略 0 宽高，不会误切窄版。
- 进出因果景时因果网的实例不重建。
- 要去的页签可以从外面给（`hub.request`，命令用，含因果景或编排景执行 `nbook.plot.open-decisions` 与打开双视图先切回因果网）；页面还没挂上时先记着，挂上时取走。

## 数据

```ts
type CausalHubPageProps = {
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 标签的状态，就地改：`tab` 是停在哪个页签，`ledger`、`secrets`、`goals`、`timeline`、`decisions` 是另外五页各自的状态。 */
    state: CausalNetPageState;
    /** `beats/causal-hub.ts` 建的控制器：在不在因果景里、要去哪个页签。 */
    hub: CausalHubController;
    open: (id: string) => void;
    openArrange: (chapterId?: string) => void;
    newEntry?: () => void;
    /** 时间轴要的几样，与它单独成页时相同。 */
    timeline: {jumps: TimelineJumps; activeDocument: Readonly<Ref<string>>; ask: ShallowRef<TimelineAsk | null>; calendar?: CalendarDraftSlot};
    /** 待定与约束的条数与已到期条数，驱动第六页签计数徽标与到期圆点；未给或未就绪时返回 null。 */
    decisionsStats?: () => {readonly pending: number; readonly overdue: number} | null;
};
```

没有事件、插槽与 expose。

定位用：根上 `data-causal-hub` 写当前页签，页签条 `data-causal-hub-tabs`，每枚页签 `data-causal-hub-tab`，待定计数 `data-causal-decisions-badge`，到期圆点 `data-causal-decisions-overdue`，每块 `data-causal-hub-pane`。
