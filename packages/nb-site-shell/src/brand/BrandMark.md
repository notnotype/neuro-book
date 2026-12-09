---
标签: []
---

# BrandMark

NeuroBook 的单色品牌图形（`mark.svg`），颜色跟随所在处的文字色，明暗两色不用换图。它是装饰：旁边总有字标或链接名称，读屏不念它。要彩色的方形图标（网页图标）用包里的 `favicon.svg` 原件，子路径 `@notnotype/nb-site-shell/brand/favicon.svg`。

## 数据

```ts
type BrandMarkProps = {
    /** 边长，单位像素；默认 22 */
    size?: number;
};
```

没有 emits、slots 与 expose。`class`、`style` 与其它 attribute 落到根元素。
