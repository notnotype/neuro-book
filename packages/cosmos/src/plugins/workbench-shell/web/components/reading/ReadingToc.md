---
标签: [state:inject]
---

# ReadingToc

精读浮岛左侧的目录栏：顶上是圆角阅读进度卡片与内嵌圆角进度条（绝不在任何圆角弹层顶边画进度线），中间是章节目录与垂直滑动高亮胶囊，底部展示条目来源摘要。

## 数据

```ts
interface Props {
    entries: ReadonlyArray<{id: string; label: string}>;
    active: string;
    /** 0 到 100 的整数。 */
    progress: number;
    sourceLabel?: string;
    categoryLabel?: string;
}
type Emits = {
    jump: [id: string];
};
```

根元素带 `data-cosmos-toc`；进度卡片带 `data-cosmos-progress`；当前项带 `aria-current="location"`。

## 隐藏通道理由

`state:inject`：读翻译端口。
