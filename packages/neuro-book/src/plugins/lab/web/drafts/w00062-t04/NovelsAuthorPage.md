---
标签: [state:local, env:timer]
标题: 小说站作者公开主页原型（第 1 轮）
别名: ["作者公开主页", "作者页", "NovelsAuthorPage"]
---

# NovelsAuthorPage

`w00062 t04` 第 1 轮可交互原型，承载 `novels.neurobook.net/authors/<username>`。页面复用 `w00062-t01` 站点外壳（顶栏、页脚与窄屏底部标签栏）、`w00062-t03` 作品数据与封面资源以及隐藏作者名的书目条目副本 `NovelsAuthorWorkCard`；所有视图状态由 `model.ts` 纯函数推导。

## 布局

- 根节点声明 `container-name: ns-shell; container-type: inline-size;`，内部保持单一滚动容器（`.na-scroll`，挂 `.nb-ui-scrollbar-thin` 与 `.nb-ui-scrollbar-stable`），`<= 720px` 底部固定标签栏不产生页面横向溢出。
- 内容列上限 `1160px` 居中，与 `NovelsShell`、`NovelsDiscover` 对齐（桌面左右内边距 `24px`，`<= 960px` 为 `20px`，`<= 720px` 为 `16px`）。
- 正常态与加载态自上而下为：出版扉首 `NovelsAuthorHeader` → 留白分隔（桌面 `36px`、窄屏 `24px`）→ 定高 `34px` 目录工具行（左标题与静默等宽计数，右 `SegmentedControl variant="raised" size="sm"` 排序槽）→ 单条 `1px --page-rule` 发丝线 → 双列/单列书目网格 → 定高 `64px` 底部翻页行（“加载更多”按钮或“已显示全部 N 部”尾注）。
- 404（作者不存在或公开作品数为 0）与加载失败态在 `<main>` 内水平垂直居中渲染 `EmptyState`，沿用 `w00062-t01` 站点 404 与 `w00062-t03` 失败态画法。

## 交互

- 排序在“最近更新”与“字数最多”间切换后立即重排作品列表并重置游标到首页；仅有 1 部公开作品时，排序槽以 `opacity` / `visibility` / `inert` 隐藏，工具行保持 `34px` 高度不塌陷。
- 存在 `nextCursor` 时，点击“加载更多”追加下一页公开作品，仅对新追加条目播放入场动画，已展示条目不重播。
- 点击书目卡发出 `navigate`（`kind: "work"`）；点击书目卡标签发出 `navigate`（`kind: "tag"`）；作者本人点击“编辑主页”发出 `navigate`（`kind: "edit-profile"`，目标 `/me/settings`）；404 点击“返回首页”发出 `navigate`（`kind: "home"`）；失败态点击“重试”重新加载回到 `ready`。
- 顶栏搜索、书架、写作、品牌徽记、用户菜单与页脚链接同样通过 `navigate` 回调回报目标，不执行真实路由跳转。

## 数据

```ts
type NovelsAuthorPageProps = {
    /** 查看身份（访客或作者本人）；默认 "guest"。 */
    readonly initialViewer?: AuthorViewerRole;
    /** 初始公开作品数量档位（12 / 6 / 1 / 0）；默认 12。 */
    readonly initialWorkCount?: AuthorWorkCountPreset;
    /** 初始是否包含作者简介；默认 true。 */
    readonly initialHasBio?: boolean;
    /** 初始是否模拟用户名不存在；默认 false。 */
    readonly initialUnknownAuthor?: boolean;
    /** 初始使用默认样本或接近字数上限的长资料样本；默认 "default"。 */
    readonly initialProfileVariant?: "default" | "long";
    /** 初始加载态；默认 "ready"。 */
    readonly initialLoadState?: AuthorLoadState;
    /** 初始排序；默认 "updated"。 */
    readonly initialSort?: AuthorWorksSort;
    /** 初始模拟请求延迟（毫秒）；默认 0。 */
    readonly initialLatencyMs?: AuthorPageLatencyMs;
};

type NovelsAuthorPageEmits = {
    (event: "navigate", target: AuthorNavTarget): void;
};
```

无 slots；未声明 attrs 透传至根节点 `div`。`expose` 暴露 `viewer`、`workCountPreset`、`hasBio`、`unknownAuthor`、`loadState`、`sort`、`latencyMs`、`lastNavTarget` 及对应更新方法，供 `NovelsAuthorFixture` 控件条驱动。

## 状态

- 页面四态切换（`loading` / `error` / `not-found` / `ready`）：`<Transition name="na-stage-fade" mode="out-in">` 仅过渡 `opacity`（入场 `--motion-base` / `--ease-layout`，退场 `--motion-fast` / `--ease-dialog-leave`）。
- 首次进入 `ready` 或由 `loading` 切入 `ready`：页头 `NovelsAuthorHeader` 与首屏书目卡各播一次轻量 `opacity + transform` 入场（`--motion-move` / `--ease-layout`）。
- 排序切换：书目网格按与 `SegmentedControl` 滑块推进一致的方向做 `6px` 横向 `opacity + transform` 入场。
- 排序槽显隐（`workCount <= 1` ↔ `> 1`）：`opacity` 与延迟 `visibility` 过渡（`--motion-fast` / `--ease-layout`），零高度位移。
- 加载更多追加：按钮原地进入 `loading` 态，追加的卡片仅对新增索引播放纵向 `8px` 入场；全部加载完成后在定高 `64px` 行内原地以 `opacity` 切换为“已显示全部 N 部”。
- 减弱动效（`prefers-reduced-motion: reduce`）：所有位移动画切换为纯 `opacity` 淡入（`--motion-base`，`transform: none`），不丢弃状态过渡反馈。

## 不支持

不实现真实网络请求、关注/粉丝、作品筛选面板或站内路由跳转。

## 隐藏通道理由

- `state:local`：持有原型当前查看身份、排序、分页游标、模拟加载态、搜索草稿与动效代次，仅作草稿页面交互状态，不外泄全局副作用。
- `env:timer`：仅在模拟延迟切至 `400ms` 时延迟结算排序、重试与“加载更多”，并在发起新请求或卸载前清理定时器。
