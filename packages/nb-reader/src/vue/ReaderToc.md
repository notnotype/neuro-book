---
标签: [state:inject]
别名: ["阅读器目录", "Reader Toc"]
---

# ReaderToc

阅读器里的分卷目录列表：顶部是章数与正倒序切换，下面按卷分组、每卷可折叠，每章一行（当前章标记、章名、字数）。外壳（桌面右侧 `Drawer` 或手机底部 `Drawer`）与滚动容器由宿主给。行为合同见 [`site.novels`](../../../../docs/specs/site/novels.md) 输出 14。

## 布局

所有章行等高；当前章用强调色字面加左侧圆点标记，不只靠颜色。卷标题是一行可点的按钮，带随开合旋转的小箭头。挂载后把当前章滚到可见区中央。

## 交互

- 点章发出 `select-chapter`，章 id 取自 `groups`。
- 点正倒序按钮发出 `update:reversed`；倒序由本部件做：`reversed` 为真时卷序与每卷内的章序一起翻，宿主始终传正序的 `groups`。
- 卷的展开：一开始展开哪些卷由宿主给（`defaultExpandedVolumeIds`，不给则全部展开，长篇宿主传最新几卷）；当前章所在的卷一开始总是展开，当前章换到别的卷时那一卷也跟着展开，读者手动收起过的卷不再被改回。之后的开合由本部件自己记，面板关掉重开不保留（宿主需要保留时再加受控属性）。

## 数据

```ts
type ReaderToc = {
    groups: readonly ReaderVolumeGroup[];
    /** 当前章 id；没有时为 null */
    currentChapterId: string | null;
    /** 是否倒序，由宿主持有；必填 */
    reversed: boolean;
    /** 一开始展开的卷 id；默认全部展开 */
    defaultExpandedVolumeIds?: readonly string[];
};

type ReaderTocEmits = {
    (event: "select-chapter", chapterId: string): void;
    (event: "update:reversed", next: boolean): void;
};
```

没有插槽与 expose；attrs 落在根 `div`。根带 `data-reader-toc`，卷带 `data-reader-toc-volume` 与 `data-volume-open`，卷的开关带 `data-reader-toc-volume-toggle`，章按钮带 `data-reader-toc-chapter`，排序按钮带 `data-reader-toc-action="toggle-order"`。字数按当前语言格式化。

## 不支持

不分页、不虚拟滚动（一本书的章数在几百以内）；不显示章的发布时间与阅读状态。
