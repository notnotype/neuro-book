---
标签: [state:inject]
别名: ["听书条", "听书迷你播放条", "Reader Listen Bar"]
---

# ReaderListenBar

听书迷你播放条：一行状态文字加上一句、播放或暂停、下一句、展开、停止五个按钮。只是位置与样式的预留，没有接朗读引擎（听书另立项，见 [w00062 t02 计划](../../../../.agents/works/w00062-site-novels-redesign/tasks/t02-reading-pages/plan.md)）。产品里听书入口是灰显的（`ReaderChrome` 的 `listenMode="reserved"`），迷你条只在演示模式里切得出来。

## 布局

停靠在手机底栏正上方（`bottomBarOpen` 为真时上抬，不然贴着屏幕底），桌面在舞台底部居中；桌面高 44px、按钮是 `sm` 档；手机高 52px、按钮是触控档（`touch`，44px），上抬的距离是底栏高（60px）加间隙；宽最多 420px，绝对定位、不推动正文。停靠的面不用浮层的阴影档，只有轻底影与发丝描边。状态文字过长时截断。

## 交互

五个按钮各发出一个事件，不带载荷。`visible` 为假时同时写 `aria-hidden` 与 `inert`，条淡出并下沉。出入与上抬只动 `transform` 与 `opacity`，`prefers-reduced-motion` 下缩成淡入淡出；`animated` 为假时不过渡。

## 数据

```ts
type ReaderListenBarProps = {
    visible: boolean;
    playing: boolean;
    /** 状态文字，由宿主按语言备好；必填 */
    statusLabel: string;
    isMobile: boolean;
    /** 手机底栏是否展开 */
    bottomBarOpen: boolean;
    /** 是否过渡；默认 true */
    animated?: boolean;
};

type ReaderListenBarEmits = {
    (event: "toggle-play" | "prev-sentence" | "next-sentence" | "expand" | "stop"): void;
};
```

没有插槽与 expose；attrs 落在根 `aside`。根带 `data-reader-listen-bar` 与 `data-listen-playing`，按钮带 `data-listen-action`（`prev`、`toggle-play`、`next`、`expand`、`stop`）。

## 不支持

语速、定时关闭、音色、跟读粒度；这些留给以后的完整播放面板。
