---
标签: [state:local, state:inject, env:portal]
别名: ["待排构想浮笺", "Unplaced ideas"]
验证入口: ForeshadowBoard
---

# ForeshadowIdeas

伏笔脉络轴右下角的“待排章”浮钮与向上展开的待排构想浮笺（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 11）。

## 布局与交互

- 浮钮：胶囊、毛玻璃面，写“待排章”与条数，右边一个箭头，展开时转 180 度。
- 浮笺：nb-ui `Popover` 的结构模式，贴在浮钮上方、右对齐，宽至多 428 像素、高至多 440 像素。头写“待排构想”与“N 条未排”；身一条一行（行间细线，不套卡片）：名字、排埋设或排回收，下面一行“排到第几章”的数字框（初值是建议章）与“落轴”；脚左边写不能写的原因，右边“新构想”。
- 列表是 `ForeshadowIdeaList`，编排景右岛的“伏笔构想”用同一份。
- 落轴：数字框回车或点按钮，按钮进入进行中，别的行的“落轴”停用；成功后这一条随宿主重读从列表里消失，失败原因写在列表下面的播报区（`role="alert"`）。
- 新构想：收起浮笺、发 `create-idea`。

## 数据

```ts
type ForeshadowIdeasProps = {
    items: readonly (UnplacedItem & {suggested: number})[];
    names: Readonly<Record<string, AuthorName>>;
    /** 章数；0 时不能落轴。 */
    total: number;
    blockedReason?: string;
    /** 落轴：resolve 失败原因或 null。 */
    place: (rowId: string, role: "plant" | "payoff", chapter: number) => Promise<string | null>;
};

type ForeshadowIdeasEmits = {
    (event: "create-idea"): void;
};
```

## 状态

- 收起、展开：浮层入退场走 `.nb-ui-popover-motion`；箭头旋转走 `--motion-base`。
- 空：写“都排上了”，“新构想”照常可用。
- 不能写（按计划读、世界只读、没有章）：数字框与“落轴”停用，原因写在脚的左边。

## 隐藏通道理由

- `env:portal`：浮笺经 nb-ui `Popover` 传送（目标同 `Popover`）。
- `state:inject`：界面文字经注入的文字端口取，并在因果景枢纽页签退居后台时收起浮笺。
- `state:local`：展开状态、每条改过的章号、进行中的那一条与失败原因。
