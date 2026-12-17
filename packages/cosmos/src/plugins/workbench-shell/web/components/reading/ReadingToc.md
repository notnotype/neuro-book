---
标签: [state:inject]
---

# ReadingToc

精读弹层左侧的目录：顶上是阅读进度的小胶囊，下面是章节列表，当前章节旁的圆点沿列表滑动。进度只在这里和窄屏时的底部胶囊里显示，不在任何圆角面的顶边画进度线。

## 数据

```ts
interface Props {
    entries: ReadonlyArray<{id: string; label: string}>;
    active: string;
    /** 0 到 100 的整数。 */
    progress: number;
}
type Emits = {
    jump: [id: string];
};
```

根元素带 `data-cosmos-toc`；进度带 `data-cosmos-progress`；当前项 `aria-current="location"`。

## 隐藏通道理由

`state:inject`：读翻译端口。
