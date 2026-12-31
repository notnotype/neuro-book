---
标签: [state:local]
别名: ["章节体检"]
---

# ChapterLoop

写完一章以后的体检：一行 [`ChapterCheck`](ChapterCheck.md)，放在“本章剧情”（[`ChapterCheatView`](ChapterCheatView.md)）里，从“更多”打开。

## 布局与交互

铺满给它的宽，260 像素起不横向溢出，高度随内容，滚动归外面。

- 在这里点的体检有了结果就展开。别处（写作助手、另一个窗口）跑完的只换状态，不展开。
- 换章时收起。

## 数据

```ts
type Props = {
    /** `useChapterCheck` 的结果，跟着同一章走。 */
    check: ChapterCheckState;
    chapterId: string;
    onOpenModels: () => void;
};
```

读取与开始、取消都在 `beats/chapter-loop.ts` 里，由外面的视图拿着：收起来的时候，“更多”上也要看得出体检过期了。接不上体检的服务时不画。

## 状态

状态的画法在 `ChapterCheck` 里。体检在项目进程里跑，关掉窗口也照跑；回来以后读状态，还在跑就隔 2 秒看一次。

## 隐藏通道理由

- `state:local`：这一行开着没有。
