---
标签: [state:local, state:inject]
别名: ["伏笔工具条", "Foreshadowing toolbar"]
---

# ForeshadowToolbar

伏笔脉络轴的一行工具（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 11）。页面把它放进 canon 的页头，和标题、“在看”合成一块，不另起一条顶栏；Lab 里由 `ForeshadowBoard` 自己画在上沿。

## 布局与交互

- 左：看法（`SegmentedControl`：按卷脉络、按人物、按物件）；两卷以上时再出一个卷的下拉（全书或某一卷，写章的范围）。
- 右：需留心（有久没提的才出：警告色点、条数；按下后整块换警告色淡底，再按收回），搜索（带放大镜图标、可清空），“+ 新建伏笔”（主按钮；不能写时停用，悬停写原因）。
- 按工具条自己的宽度（容器查询，不按窗口）：窄于 480 像素时两组各占一行，“+ 新建伏笔”靠右，搜索框另起一行铺满；窄于 320 像素（IDE 布局里被侧栏挤窄的编辑区）时看法分段改为换行，标签不截断，这时没有滑动指示块。

## 数据

```ts
type ForeshadowToolbarProps = {
    lens: "volume" | "person" | "object";
    attention: boolean;
    query: string;
    volume: number | null;
    volumes: readonly TimelineVolume[];
    total: number;
    attentionCount: number;
    blockedReason?: string;
};

type ForeshadowToolbarEmits = {
    (event: "update:lens", value: "volume" | "person" | "object"): void;
    (event: "update:attention", value: boolean): void;
    (event: "update:query", value: string): void;
    (event: "update:volume", value: number | null): void;
    (event: "create"): void;
};
```

## 状态

需留心的按下与收回：底色、边框与字色走 `--motion-fast`，布局曲线。其余控件的过渡归 nb-ui。

## 隐藏通道理由

`state:inject`：界面文字经注入的文字端口取。

`state:local`：量到的工具条宽度（决定视角分段换不换行）。
