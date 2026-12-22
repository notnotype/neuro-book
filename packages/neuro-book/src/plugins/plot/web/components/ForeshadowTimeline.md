---
标签: [state:local, state:inject]
别名: ["伏笔脉络轴画布", "Foreshadowing Timeline"]
---

# ForeshadowTimeline

伏笔脉络轴的画布（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 10–11）：上面一条章节刻度尺，下面一行一条伏笔丝弦。只摆位置、发选择；行怎么摆（珠子、实线、虚线、点线、分组）由 `foreshadow-timeline.ts` 算好传进来。

## 布局与交互

- 一个滚动容器同时管横竖两向。刻度尺吸顶：左上角写条数与重要程度的图例（主、支、次三色点），右边是卷的范围（活页夹顶层分组，左右两道细线夹住卷名）、刻度（间隔取 1、2、5 的十倍数里相邻不少于 88 像素的最小一个，第一章总在；被朱砂章签盖住的刻度数字不画，刻度线照画）与所选位置的朱砂章签。网格线与朱砂针画到画布底，行少时也不在最后一行下面断掉。
- 每行左边的名字列吸左（宽 236 像素，容器窄于 640 像素时 148 像素）：重要程度色点、名字、需留心时的呼吸点；下面一行写种类与状态（久没提用警告色，收了用成功色）。宽时名字与副行单行、放不下用省略号；窄时两者都折行、不截断，左上角只写条数、不画图例。右边是轨道。
- 每章的像素按可用宽度均分，少于 8 像素时改成横向滚动；轴第一次放不下、出现横向滚动时把所选位置滚到视野中间（先量到宽、后收窄的也算），之后不再自动滚。宽度一变就重算，珠子不做位移过渡（拖窗口宽度是高频操作）。
- 轨道：写了的节点之间实线（收了的绿、放弃的灰），最后写的节点到所选位置的虚线（久没提的那段用警告色），所选位置之后到最晚的打算写的节点细点线。所选位置那一章画一道朱砂虚竖线，竖线右边整片压一层极淡的底色。
- 珠子：埋下实心，呼应空心，误导菱形（警告色），收一部分半实心，收（成功色带勾）；打算写的描边换虚线；同章几个节点并成一颗；全是悬念答案派生的右上角一个信息色小点。章号写在珠子下面，挨得太近的只写前一个。点按区 28×28。
- 按人物、按物件看时每组上面一行组头（首字徽记、名字、条数），组头的名字随横滚吸左；“没关联人物/物件”一组的徽记是一条短横、中性底色。
- 点一行（名字或空白处）发 `select(行, null)`；点珠子发 `select(行, 珠子)`。悬停整行换底色，名字列跟着换；打开着抽屉的那一行用强调色淡底；需留心开着时久没提的行用警告色淡底，其余压到 26% 不透明；放弃的行 58% 不透明。
- 键盘：名字按钮在 Tab 序里，上下键换行；右键进到这一行的珠子，左右键在珠子间走，左到头回到名字；Enter、空格打开。吸顶的刻度尺留出 `scroll-padding`，Tab 到的行不被挡住。

## 数据

```ts
type ForeshadowTimelineProps = {
    groups: readonly TimelineGroup[];
    lens: "volume" | "person" | "object";
    names: Readonly<Record<string, AuthorName>>;
    /** 画哪一段章（序号，从 1 起）。 */
    from: number;
    to: number;
    volumes: readonly TimelineVolume[];
    /** 所选位置所在章；0 不画竖线。 */
    now: number;
    selected?: string | null;
    attention?: boolean;
    status: (lane: TimelineLane) => {text: string; warning: boolean; success: boolean};
    kindLabel: (kind: string | null) => string;
};

type ForeshadowTimelineEmits = {
    (event: "select", lane: string, bead: string | null): void;
};
```

没有插槽与 expose。

## 状态

- 选中、需留心、压淡、悬停之间的底色与不透明度走 `--motion-fast` / `--motion-base`，布局曲线；珠子悬停放大 1.28 倍走 `--motion-fast`。
- 换透镜、换卷是整块重画，不做过渡（交给 `ForeshadowBoard` 的四态切换）。
- 呼吸点是循环动画（`--ease-loop`，2.6 秒），减弱动效时停。

## 隐藏通道理由

- `state:inject`：界面文字经注入的文字端口取（剧情与 canon 的目录）。
- `state:local`：量到的容器宽度与“已滚到所选位置”的一次性标记。
