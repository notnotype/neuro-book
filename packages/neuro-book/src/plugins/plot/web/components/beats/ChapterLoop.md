---
标签: [state:local]
别名: ["写前简报与章节体检"]
---

# ChapterLoop

写之前与写之后要做的两件事：上面一行写前简报（[`ChapterBrief`](ChapterBrief.md)），下面一行章节体检（[`ChapterCheck`](ChapterCheck.md)），中间一道细线。放在“本章剧情”（[`ChapterCheatView`](ChapterCheatView.md)）里。

## 布局与交互

铺满给它的宽，260 像素起不横向溢出，高度随内容，滚动归外面。

- 生成简报以后替作者展开；在这里点的体检有了结果也展开。别处（写作助手、另一个窗口）跑完的只换状态，不展开。
- 换章时两行收起。每章拼过的简报、改过的细纲与字数在窗口里留着。

## 数据

```ts
type Props = {
    /** `useChapterLoop` 的结果，跟着同一章走。 */
    state: ChapterLoopState;
    chapterId: string;
    onOpenModels: () => void;
};
```

读取与开始、取消都在 `beats/chapter-loop.ts` 的 `useChapterLoop` 里，由外面的视图拿着：收起来的时候，“更多”上也要看得出简报或体检过期了。接不上简报或体检的服务时不画那一行。

## 状态

状态的画法在两个子组件里。体检在项目进程里跑，关掉窗口也照跑；回来以后读状态，还在跑就隔 2 秒看一次。

## 隐藏通道理由

- `state:local`：两行开着没有。
