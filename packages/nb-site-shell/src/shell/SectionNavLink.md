---
标签: [env:route]
---

# SectionNavLink

分节导航里的一项：图标、文字与行尾一个提示点。是真链接（路由链接），当前项由调用方说了算。

## 布局

一行 `--control-h-md` 高：图标、文字（超出截断）、行尾的点。点的位置常驻，显不显都不推动文字。720 像素以下不画图标，点紧跟文字。

## 交互

点击按路由链接跳转；带修饰键的点击照浏览器的行为。当前项标 `aria-current="page"`、加底色与中等字重；只按 `current`，不按地址是否完全相同。

## 数据

```ts
import type {RouteLocationRaw} from "vue-router";

type SectionNavLinkProps = {
    to: RouteLocationRaw;
    /** 图标类名，例如 "i-lucide-user"；类名由调用方的构建扫描生成 */
    icon: string;
    label: string;
    /** 是不是当前项 */
    current: boolean;
    /** 显出提示点；默认 false */
    dot?: boolean;
    /** 点的无障碍名称（例如“待补邮箱”）；显点时要给 */
    dotLabel?: string;
    /** 加在点元素上的属性（调用方的定位点） */
    dotAttrs?: Readonly<Record<string, string>>;
};
```

没有 emits、slots 与 expose。**attribute 落在链接元素 `<a>` 上**。点元素带 `data-nb-site-dot="on"` 或 `"off"`。

## 状态

底色与文字色在悬停、当前之间按 `--motion-fast`、`--ease-layout` 过渡。点的显隐不过渡：它跟着数据走，通常在页面打开时就定了。

## 隐藏通道理由

`env:route`：它是路由链接，点击由路由执行跳转；做成事件会丢掉链接地址、中键与“在新标签页打开”。
