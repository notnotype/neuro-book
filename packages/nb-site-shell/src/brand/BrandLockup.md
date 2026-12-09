---
标签: []
---

# BrandLockup

品牌图形加“NeuroBook”字标，可带一个站点后缀（例如小说站的“小说”），两者之间一条斜线。品牌名是专名，写在组件里；后缀是界面文字，由调用方传入。

它本身不是链接，也不可聚焦：要回首页时调用方包一层 `RouterLink`，链接的名称就是里面的文字（斜线对读屏隐藏，读作“NeuroBook 小说”）。

## 布局

单行 `inline-flex`，不换行、不收缩。高度由图形（22 像素）决定。

## 数据

```ts
type BrandLockupProps = {
    /** 字标后面的站点名；不传时没有斜线与后缀 */
    suffix?: string;
};
```

没有 emits、slots 与 expose。attribute 落到根元素。
