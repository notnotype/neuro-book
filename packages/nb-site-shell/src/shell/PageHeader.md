---
标签: []
---

# PageHeader

一页的标题行，放在卡片外面：页标题用展示字体、24 像素，旁边可跟数量或状态，右端可放操作。

## 布局

单行，最小高度 `--control-h-md`（与 `SectionLayout` 的品牌行齐平）。从左到右是 `leading`、标题、`meta`、`actions`：`leading` 与 `actions` 不收缩；`meta` 占中间剩下的宽度，但不缩到放不下自己内容的程度；标题放不下时用省略号截断。与下面内容的间距由调用方给（定稿是 20 像素）。

## 数据

```ts
type PageHeaderProps = {
    /** 页标题（h1） */
    title: string;
    /** 标题元素的 id，给卡片的 aria-labelledby 用 */
    titleId?: string;
    /** 加在标题元素上的属性（调用方的定位点） */
    titleAttrs?: Readonly<Record<string, string>>;
};

type PageHeaderSlots = {
    /** 标题前面的内容，例如返回上一级的链接 */
    leading?: () => unknown;
    /** 标题后面的数量、状态行 */
    meta?: () => unknown;
    /** 右端的操作 */
    actions?: () => unknown;
};
```

根元素是 `<header>`，attribute 落在它上面。没有 emits 与 expose。
