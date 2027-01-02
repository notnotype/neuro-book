---
标签: [state:local, state:inject, env:timer, env:global, env:portal]
别名: ["禅模式顶条", "Zen bar"]
验证入口: WorkbenchShell
---

# WorkbenchZenBar

禅模式里顶上那一条：换章、字数、标记的显隐、查找、本章剧情、写作助手、版面、退出。平时不在，指针移到窗口顶边才浮现；它盖在稿纸上，出现与收起都不推正文。只显示与发事件，做什么由外壳接到命令，所以和标题栏、快捷键是同一套可用性与原因。

## 布局与交互

- 离窗口顶 10 像素、水平居中，高 36 像素。中间的空格伸缩，其余不换行；窗口变窄时先丢文字只留图标，再丢字数，最后丢“上一章、下一章”。章名最宽 190 像素，超出省略。
- 指针进到窗口顶 44 像素以内或停在条上时浮现，离开 700 毫秒后收起；刚进禅模式自己亮相 2.6 秒。按着键拖选划过顶边不算。触屏点一下顶边。
- 藏着时 Tab 照样走得进来，焦点进来就浮现；焦点在条里、目录开着、标记或版面弹层开着时不收。
- 在稿纸上打字马上收起，连顶边那道暗标也让开，停手 1.8 秒后暗标才回来。
- 动作有提醒时（`ShownSceneAction.dot`，例如写好了一版正文、右栏收着），它的按钮末尾多一个强调色的小点；顶条藏着看不到它，顶边那道暗标同时换成强调色。
- 章名前写第几章（“第 2 章 · 用钱说话”）。字数写“本章 N 字 · 今日 N”，进来以后写过才在中间多出“本次 +N”；删得比写得多就是负数，在几章之间换着写时加在一起。
- “标记”打开稿纸自己的弹层（`marksTool`，Markdown 编辑器给的是 `ZenMarksMenu`）：总开关收起或恢复全部标记，和快捷键是同一个状态；下面逐类开关和平时的设置是同一份。没有弹层可开时，这枚按钮直接收起与恢复。
- 版面弹层：纸宽三档、明暗、“只亮当前段”“当前行居中”两个带说明的开关。不透明，样子和标记弹层共用 `src/shared/zen-popover.css`。改了立即生效；存下来由外壳做。

## 数据

```ts
interface ZenBarCommand {
    /** 悬停提示，已带上快捷键。 */
    readonly title: string;
    readonly disabled: boolean;
}

type Props = {
    /** 当前章的号与名字；没有时为 null。 */
    chapter: string | null;
    directoryOpen: boolean;
    /** 命令没有登记时为 null，那一枚不画。 */
    previous: ZenBarCommand | null;
    next: ZenBarCommand | null;
    find: ZenBarCommand | null;
    /** 本章、本次、今日的字数；还没读到、没有统计时是 null。 */
    counts: {chapter: number | null; session: number; today: number | null};
    /** 场景里按需打开的视图（本章剧情）。 */
    actions: ReadonlyArray<ShownSceneAction>;
    /** 写作助手开着没有；这里没有它时为 null。 */
    companion: boolean | null;
    marksHidden: boolean;
    /** 稿纸自己的标记弹层（`EditorAreaParts.titleTool`）与它所在的编辑组；没有时为 null。 */
    marksTool?: {component: Component; panelId: string} | null;
    marksTitle: string;
    exitTitle: string;
    /** 以下四项受控。 */
    paper: "narrow" | "standard" | "wide";
    focusParagraph: boolean;
    centerLine: boolean;
    appearance: "light" | "dark";
    /** 亮相、停留与暗标的计时；缺省真实时钟，测试换成手动的。 */
    clock?: RuntimeClock;
};

type Emits = {
    (event: "toggle-directory" | "previous" | "next" | "find" | "toggle-companion" | "toggle-marks" | "exit"): void;
    /** 版面或标记弹层关了、焦点没去别处：外壳把焦点还给正文，不然焦点停在按钮上，顶条不收。 */
    (event: "layout-closed"): void;
    (event: "run-action", id: string): void;
    (event: "update:paper", value: "narrow" | "standard" | "wide"): void;
    (event: "update:focusParagraph" | "update:centerLine", value: boolean): void;
    (event: "set-appearance", value: "light" | "dark"): void;
};
```

没有插槽与 expose。浮现着时根上那条有 `data-shown`。

## 状态

浮现与收起动透明度与 10 像素位移，用 `--motion-base`；减弱动效时直接到位。不可用的命令画成禁用，悬停提示写原因或名字。

## 不支持

换位置、自定义按钮、固定常显。

## 隐藏通道理由

- `env:global`：指针在窗口顶边、在稿纸上打字都发生在组件外面，要在 `window` 上听；卸下时解除。
- `env:timer`：亮相、离开后的停留与暗标的回来。
- `env:portal`：版面弹层由 nb-ui 的 `Popover` 送到 `body`。
- `state:inject`：经 `useWorkbenchText()` 取翻译端口。
