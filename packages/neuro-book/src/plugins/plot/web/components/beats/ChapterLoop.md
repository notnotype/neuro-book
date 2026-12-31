---
标签: [state:local, env:timer]
别名: ["写前简报与章节体检"]
---

# ChapterLoop

写之前与写之后要做的两件事：上面一行写前简报（[`ChapterBrief`](ChapterBrief.md)），下面一行章节体检（[`ChapterCheck`](ChapterCheck.md)），中间一道细线。“本章剧情”（[`ChapterCheatView`](ChapterCheatView.md)）与页边的写作提醒（[`ChapterVellum`](ChapterVellum.md)）都放它，一样地用。

## 布局与交互

铺满给它的宽，260 像素起不横向溢出，高度随内容，滚动归外面。

- 生成简报以后替作者展开；在这里点的体检有了结果也展开。别处（写作助手、另一个窗口）跑完的只换状态，不展开。
- 换章时两行收起。每章拼过的简报、改过的细纲与字数留到这个组件卸载。

## 数据

```ts
type Props = {
    reads: CanonReads;
    client: PlotAuthorClient;
    chapterId: string;
    /** 从拍归纳的细纲，一行一拍。 */
    outline: readonly string[];
    /** 作者定过的目标字数，作写前简报字数一格的缺省。 */
    plannedWords?: number | null;
    nameOf: (ref: {kind: string; id: string}) => string | null;
    onOpenModels: () => void;
};
```

读取与开始、取消都经传进来的 `reads` 与 `client`，两个载体共用这一处。`client` 没有 `brief` 或 `check` 时不画那一行。

## 状态

状态的画法在两个子组件里。体检在项目进程里跑，关掉窗口也照跑；回来以后读状态，还在跑就隔 2 秒看一次。

## 隐藏通道理由

- `env:timer`：只在别处开的体检还在跑时轮询，卸载时清掉。
- `state:local`：两行开着没有、每章的草稿。
