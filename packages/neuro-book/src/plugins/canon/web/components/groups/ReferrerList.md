---
标签: [state:inject]
别名: ["反查列表", "在这里的人", "地盘", "名下物品", "Referrer List"]
---

# ReferrerList

查出来的那几块的展示层（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 60）：指向这个条目的条目，一行一个，只收属性、发事件；绑定层 `ReferrersView` 经 `context.referrers` 读（[`canon/project.md`](../../../../../../../../docs/specs/canon/project.md) 的 `referrers`）。Lab 里直接挂它。

## 布局与交互

- 一项一个小块，横着排、排满换行（Gemini 顾问第 2 轮：查出来的多是两三个字的名字，一行一项太稀，也与手写的列表长得一样）：名字是链接色的按钮（点了发 `open-entry(id)`），同一块里名字后面是淡色的副信息（`detail`，过长截断、悬停看全文）。块用细边、浅底，与上面手写的列表（一行一项、行尾有“更多”）分得开。只读：没有添加、去掉、改。
- 四态：读到之前一块占位（与一块同高，读到后原地换成内容）；空着一行淡色“还没有”；什么也没读到就失败时写原因与“重试”；读到过的项留着时又失败（“再显示更多”或重读失败），项照画、下面多一行原因与“重试”（发 `retry`）。后面还有页时末尾“再显示更多”（发 `more`）。“再显示更多”与“重试”在途时不可用（`loadingMore`、`retrying`）。
- 换位置、别处发布以后重读期间旧的行留着，读到了才换（输出 26）。

## 状态

- 项加上、去掉：新的一块淡入并从 0.97 放大，去掉的淡出，别的块滑到新位置（`--motion-base`、`--ease-layout`；移动 `--motion-move`）。
- 占位、空、有内容、失败之间换：原地淡入淡出（`--motion-fast`），不位移。减弱动效时都不过渡。

## 数据

```ts
type ReferrerListProps = {
    /** 指向这个条目的各条目（树序）。 */
    items: readonly {id: string; name: string; detail?: string}[];
    /** 读到之前、读到了、读失败。 */
    state: "loading" | "ready" | "failed";
    /** 失败的原因（已翻成界面文字）；`state` 是 `ready` 时也可以有（读到过的项留着，下面写原因）。 */
    reason?: string;
    /** 后面还有页。 */
    more?: boolean;
    /** 下一页在途。 */
    loadingMore?: boolean;
    /** 重试在途。 */
    retrying?: boolean;
};

type ReferrerListEmits = {
    (event: "open-entry", id: string): void;
    (event: "more"): void;
    (event: "retry"): void;
};
```

## 测试与 Lab

- `ReferrerList.dom.test.ts`：四态、点名字发 `open-entry`、副信息、“再显示更多”与“重试”。
- Lab 场景：有内容（带副信息）、空、读到之前、失败、有更多、英文。
- e2e 的属性：根 `data-referrers-state`（`loading`、`ready`、`failed`），每行 `data-referrer`，名字 `data-open-entry`，副信息 `data-referrer-detail`，空态 `data-referrers-empty`，重试 `data-referrers-retry`，“再显示更多” `data-referrers-more`；块的根 `data-referrers='<标签名>'` 在绑定层上。
