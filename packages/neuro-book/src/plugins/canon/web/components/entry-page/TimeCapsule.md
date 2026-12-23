---
标签: [state:inject]
别名: ["时光胶囊", "Time Capsule"]
---

# TimeCapsule

页头右上角的时光胶囊（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 7）：写这一页看的是哪一章、哪条线，这个条目一共变过几处；两边顺着章走，点中间展开时光书签带。受控：位置与展开都由外面给。

## 布局与交互

- 一枚胶囊：往前、书签图标加“第 N 章 · 线名”与“N 变”、向下箭头、往后。只有主线时不写线；固定看一条分支线时换成分支图标、强调色浅底。停在一章开头还是末尾、算没算还没发生的情节，写在悬停提示与读屏名里。
- 往前、往后各走一章（到那一章的末尾，最前面是“最初”），发 `update:position`；到头了不可用。要停在某章开头、搜一章，用展开以后带子上的“在看”（`ViewPointPicker`）。只有“最初”一个位置时不出这两个按钮。
- 点中间发 `update:open`；`aria-expanded`、`aria-controls`（`controls`）指着展开的那一块。
- 左边一格是标记，同时只写一样：原来选的那一章不在了，或这时还没出场。
- `locked` 非空（有没提交的主文字）时两边不可用、悬停写原因；中间照样能展开。

## 数据

```ts
interface TimeCapsuleProps {
    chapters: readonly PositionChapter[];
    position: string;
    open: boolean;
    controls: string;
    /** 这个条目一共变过几处；还不知道时为 null，不写。 */
    changes?: number | null;
    planned?: boolean;
    locked?: string;
    notAppeared?: boolean;
    positionGone?: boolean;
    lineOptions?: readonly LineOption[];
    line?: string;
    resolvedLine?: string;
}
type TimeCapsuleEmits = {
    (event: "update:position", value: string): void;
    (event: "update:open", value: boolean): void;
};
```

## 状态

展开时箭头转半圈（`--motion-fast`），减弱动效时直接换。

## 隐藏通道理由

`state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
