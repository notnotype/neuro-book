---
标签: [state:inject]
别名: ["模块轻轨", "Entry Rail"]
---

# EntryRail

条目页的模块轻轨（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 9、54）：一行横排的分页，后面跟“管理模块”与“更多”，右端是这一页的几种看法。分页全由宿主给（这个条目上启用的模块、插件的附加分页），这里不写死任何一个。受控。

## 布局与交互

- 分页是 nb-ui `Tabs`（`variant="plate"` 无底槽浮纸形态，与右端 `ViewSwitch` 同源）：图标、名字、条数；放不下的收进末尾的“更多 N”，选中的总看得见。第一个看法（附加分页、涉及情节）前留白分组，不画竖分隔线。
- `canManage` 时后面有“＋”（管理模块，发 `manage`；`reason` 非空时不可用、悬停写原因）；`menu` 非空时有“更多”，选了一项发 `menu(id)`。两个按钮在分页条外面：`tablist` 里只能是分页。
- 右端是看法的切换（`looks`，nb-ui `ViewSwitch` 无底槽浮纸），换了发 `update:look`；这一页没有看法时不出。
- 在一页上右键（`canManage` 时）发 `context(分页, 坐标)`，菜单由外面画。
- 容器窄于 560 像素时看法换到下一行。

## 数据

```ts
interface EntryRailProps {
    tabs: readonly EntryTab[];
    modelValue: string;
    tabId: (value: string) => string;
    panelId: string;
    canManage?: boolean;
    reason?: string;
    menu?: readonly {id: string; label: string; iconClass?: string; tone?: "danger"; disabled?: boolean; separator?: boolean}[];
    looks?: readonly {value: string; label: string; iconClass?: string}[];
    look?: string;
}
```

## 隐藏通道理由

`state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
