---
标签: [state:local]
---

# NovelsReaderR1

w00059 t05 第 1 轮静态稿：官方小说站沉浸阅读页与段评抽屉（`/novels/:workId/chapters/:chapterId`）。

- 暖桌面底（`--bg-main`）上浮起唯一一块暖白稿面（`--page-surface`），消费宋体 `--font-display`、楷体强调 `--font-emphasis` 与 `34em` 版心。
- 候选 2A（`variant="margin"`）：页边右缘批注气泡、去顶栏（右下角轻磨砂工具组）、宽屏展开段评时暖纸同宽左移并栏阅读。
- 候选 2B（`variant="inline"`）：48px 常驻极简顶栏 + 进度细线、段末行内角标、展开段评时右侧磨砂抽屉覆盖（纸面零位移）。
- 同时覆盖：关闭“显示段评”纯享态、章末“改稿前的段评”（带楷体原句摘录）、发段评 `revision_outdated` 零丢草稿刷新提示，以及 390px 手机轻点 0 评论段底部轻确认条。

```ts
type Props = {
    /** 候选形态："margin" 页边批注 | "inline" 段末角标；默认 "margin"。 */
    variant?: "margin" | "inline";
    /** 初始打开段评抽屉的段落键；默认 null。 */
    openParagraphKey?: string | null;
    /** 抽屉初始模式；默认 "paragraph"。 */
    drawerMode?: "paragraph" | "detached" | "toc";
    /** 是否显示段评气泡；默认 true。 */
    showBubbles?: boolean;
    /** 是否展示发段评遇到章节刚更新的零丢草稿提示；默认 false。 */
    outdatedError?: boolean;
    /** 390px 手机端轻点 0 评论段后的轻确认条目标段键；默认 null。 */
    mobileSelectedEmptyKey?: string | null;
    /** 是否置顶展示章末作者的话与评论区；默认 false。 */
    endFocus?: boolean;
    /** 章末评论区初始标签页；默认 "chapter"。 */
    endTab?: "chapter" | "detached";
};
```
