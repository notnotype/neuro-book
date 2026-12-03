---
标签: [state:local]
---

# NovelsWorkDetailR1

w00059 t05 第 1 轮静态稿：官方小说站作品详情页（`/novels/:workId`）。

- 顶行固定 `36px` 导航轨：左端“返回书库”，右端预留状态槽仅在 `unlisted` 时显示“仅凭链接可见”，与 `public` 作品头区保持严格零位移。
- 头区将 AI 创作声明（中性细框 + 图标，紧跟作者署名）与连载状态（柔光色底 + 状态圆点，紧跟字数进度）在形态与空间上双重解耦。
- 下部用 `Tabs` 切换“目录”（顶行直达最新章、正序/倒序、卷前章节与去框化分卷折叠）与“作品评论”（作者置顶、严格两层回复、脱敏占位）。

```ts
type Props = {
    /** 默认激活标签页；默认 "toc"。 */
    tab?: "toc" | "comments";
    /** 作品可见性态；默认 "public"。 */
    visibility?: "public" | "unlisted";
    /** 封面态；默认 "image"。 */
    coverMode?: "image" | "none";
    /** 是否有上次阅读进度；默认 true。 */
    hasProgress?: boolean;
    /** 作品是否允许评论；默认 true。 */
    commentsEnabled?: boolean;
};
```
