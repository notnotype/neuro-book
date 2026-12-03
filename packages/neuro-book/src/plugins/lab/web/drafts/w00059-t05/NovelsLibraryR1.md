---
标签: [state:local]
---

# NovelsLibraryR1

w00059 t05 第 1 轮静态稿：官方小说站（`novels.neurobook.net`）公开书库首页（`/`）。

- 直接进入公开书库，无宣传 Hero；顶栏承载品牌、书库/创作中心导航与账号菜单。
- 筛选条含书名/作者/标签搜索、连载状态、AI 创作方式、排序；下方固定高结果计数行保证筛选前后零垂直位移。
- 并排支持两种浏览形态：`grid`（候选 1A 双列书目卡）与 `list`（候选 1B 单列出版目录）；无封面作品使用仅靠 `nbook` 纸墨层级构成的素纸缺省护封。

```ts
type Props = {
    /** 作品列表候选形态；默认 "grid"。 */
    layout?: "grid" | "list";
    /** 数据状态；默认 "typical"。 */
    state?: "typical" | "filtered-empty" | "empty";
    /** 顶栏是否登录态；默认 true。 */
    signedIn?: boolean;
};
```
