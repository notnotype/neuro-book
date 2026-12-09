---
标签: []
---

# SectionNavGroup

分节导航里的一组：给组起名字，按需画出组名。放在 `SectionLayout` 的 `nav` 插槽里。

## 布局

纵向排列组内各项。`showTitle` 时上面一行小字组名（对读屏隐藏，组的名称已经由根元素给出）。`SectionLayout` 在 720 像素以下时改成横排、不写组名，相邻两组之间一道竖线。

## 数据

```ts
type SectionNavGroupProps = {
    /** 组的名称：读屏用，showTitle 时也画出来 */
    label: string;
    /** 默认 false；只有一组时通常不写组名 */
    showTitle?: boolean;
};

type SectionNavGroupSlots = {
    /** 若干 SectionNavLink */
    default?: () => unknown;
};
```

根元素是 `role="group"`，attribute 落在它上面；组名那一行带 `data-nb-site-nav-group-title`。没有 emits 与 expose。
