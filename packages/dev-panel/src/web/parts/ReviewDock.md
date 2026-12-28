---
标签: [state:local]
---

# ReviewDock

产物画布底部的轻量审阅条：收拢答题进度与按题跳转、下一题、全页唯一的标注入口、打开核对单与收起，不挤占画布宽度。核对单展开时平滑退让隐藏，避免两层浮层重叠。

## 布局

- 桌面（宽度 ≥ 640px）：绝对定位在画布容器底边居中（距底 16px），单行悬浮条，采用光学半透明面板底色与柔和投影；收起时缩成右下角紧凑胶囊（距右、距底 16px）。
- 窄屏（`390×844`，宽度 < 640px）：贴满底边（宽 100%，高 54px，顶部左右圆角），无横向溢出；保留进度跳转、标注入口、打开核对单与收起，隐藏次要的“下一题”与历史快捷图标（核对单内可直达历史）。
- 内容变多时先截断只读提示文本，不撑宽整条。

## 交互

- 点进度按钮展开向上的 `DropdownMenu`，列出当前全部活动题（标注已答、草稿已填、页面里没有、必答；标题开头已有编号时不重复加序号），点选触发 `jumpQuestion`。
- 点“下一题”发出 `nextQuestion`；由宿主按题表顺序滚到下一道未答题（若为页外题则打开核对单并聚焦）。
- 点“标注”发出 `toggleAnnotate`（区分键盘触发与鼠标触发，供宿主管理焦点归还）；这是整页唯一的标注入口。
- 点“核对提交”发出 `openSheet('form')`；点历史图标发出 `openSheet('history')`。
- 点收起按钮把底部条折叠到右下角胶囊，点胶囊重新展开。

## 数据

```ts
type Props = {
    /** 当前版本的全部题目状态（按自然顺序）。 */
    questions: QuestionState[];
    /** 当前草稿（受控只读，用来计算进度与待提交数）。 */
    draft: AnswerDraft;
    /** 历史答复份数，大于 0 时桌面端显示历史快捷入口。 */
    historyCount: number;
    /** 当前产物的采纳状态，用来在历史图标右上角显示小点。 */
    adoption: "none" | "waiting" | "adopted";
    /** 是否正在标注模式。 */
    annotateMode: boolean;
    /** 当前能否进入标注模式。 */
    canAnnotate: boolean;
    /** 不能答复的原因；非空时显示只读条。 */
    disabledReason: string | null;
    /** 当前查看的是否为旧版本。 */
    isOldVersion: boolean;
    /** 最新版本号（用于旧版条上的“切回 vN”）。 */
    latestVersion: number | null;
    /** 当前正在查看的版本号（用于旧版只读条上的“看 vN 题表”）。 */
    viewingVersion?: number | null;
    /** 核对单当前是否展开；展开时底条隐退并 `inert`。 */
    sheetOpen: boolean;
    /** 还有没有下一道未答题（由宿主按自然顺序计算）。 */
    hasNextQuestion: boolean;
    /** 是否刚完成一次提交且尚未修改草稿（仍有待答题时主按钮仍显示“核对提交”）。 */
    justSubmitted?: boolean;
    /** 是否有提交请求正在进行；为真时底条显示提交中状态与“查看进度”。 */
    pending?: boolean;
    /** 提交超过 2 秒的进度提示文字。 */
    slowText?: string;
    /** 页面自绘脚本抛错时的降级提示（非空时显示“页面控件出错”直达核对单）。 */
    pageError?: string | null;
};

type Emits = {
    jumpQuestion: [id: string];
    nextQuestion: [];
    toggleAnnotate: [viaKeyboard: boolean];
    openSheet: [view: "form" | "history"];
    switchLatest: [];
};
```

- slots：无。
- expose：`focusAnnotateButton(): void`（退出键盘标注模式时供宿主归还焦点）。
- attrs：不透传额外属性。

## 状态

- 常规态：显示进度（`done / total`）、下一题（有未答题时）、标注钮、打开核对单按钮、历史图标（有历史时）和收起钮；有未填的页外题或作废题时最左侧显示警告入口；页面脚本抛错时显示“页面控件出错”入口直达核对单。
- 核对单展开态（`sheetOpen === true`）：透明度和位移动画退让（`opacity`、`transform`，使用 `--motion-base`、`--motion-move`、`--ease-layout`），并挂 `inert` 移出 Tab 顺序。
- 收起态：右下角胶囊，显示状态点与待交/待答计数（提交中显示“提交中…”）。
- 提交中态（`pending === true`）：隐藏常规操作与标注入口，显示转圈、`slowText || "正在提交答复…"` 及“查看进度”按钮。
- 只读态：显示只读原因；若在看旧版提供“切回 vN”，始终提供“看 vN 题表 / 查看题目 / 查看详情”打开核对单，有历史时另提供“交过 N 次”入口。
- 减弱动效与减弱透明下自动关闭位移与模糊。

## 不支持

- 不直接修改草稿，也不直接发起任何网络请求。
- 不渲染答题表单或提交回执（由 `ReviewSheet` 承载）。
