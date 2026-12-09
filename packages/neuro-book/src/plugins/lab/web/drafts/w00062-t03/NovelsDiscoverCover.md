---
标签: [state:local]
验证入口: NovelsDiscover
---

# NovelsDiscoverCover

发现页专用的 2:3 书籍护封展示件，延续 `packages/nb-site-novels-web/src/components/WorkCover.vue` 的素纸双墨框缺省护封与图片封面画法，所有颜色、圆角与投影均消费主题 token。

## 布局

- `sm`：桌面 `48×72px`，`@container ns-shell (max-width: 720px)` 下 `44×66px`，用于继续阅读条缩略封。
- `md`：桌面 `100×150px`，窄屏 `88×132px`，用于双列/单列书目条目。
- 尺寸固定、不收缩；有封面图片时以 `object-fit: cover` 铺满并叠一层极轻的书脊折痕与内描边。

## 交互

纯展示零件，无点击或键盘交互；图片加载失败时自动回退为素纸缺省护封。

## 数据

```ts
type NovelsDiscoverCoverProps = {
    /** 作品书名；用于缺省护封标题与图片 alt。 */
    readonly title: string;
    /** 作者显示名；用于缺省护封底部署名。 */
    readonly authorName: string;
    /** 封面地址；为空时直接渲染素纸护封。 */
    readonly coverUrl: string | null;
    /** 预留契约字段（对应 WorkSummary.themeColor）；原型统一消费主题细线 token。 */
    readonly themeColor?: string | null;
    /** 尺寸档位；默认 "md"。 */
    readonly size?: "sm" | "md";
};
```

无 emits、无 slots、无 expose；未声明 attrs 透传至根节点 `div`。

## 状态

- 图片态：`coverUrl` 非空且未出错时渲染 `<img>`；`coverUrl` 变化时自动清除先前的失败标记。
- 缺省护封态：`coverUrl` 为空或图片加载失败时显示双线素纸墨框、最多三行截断的宋体书名、短横线与单行截断作者名。
- 过渡：不过渡，避免列表翻页或筛选切换时护封闪烁。

## 不支持

不提供封面上传、裁剪、编辑或大图预览。
