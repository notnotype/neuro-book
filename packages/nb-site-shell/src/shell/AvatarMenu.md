---
标签: [env:portal]
---

# AvatarMenu

“头像加名字”的账号菜单按钮，放在顶栏右端或全高侧栏底部两处。菜单里有什么、选了以后做什么都由调用方定；组件只管按钮的样子与菜单往哪边开。未登录时的“登录”按钮不归它，调用方自己画。

## 布局

| `placement` | 按钮 | 菜单 | 720 像素以下 |
|---|---|---|---|
| `top-bar` | 内容宽；箭头向下 | 向下展开、右缘对齐，最小 188 像素 | 只剩头像 |
| `sidebar` | 占满一行、名字左对齐；箭头向上 | 向上展开、与按钮同宽 | 内容宽：头像、名字（最宽 8 个字，位置不够时更短）与向下的箭头 |

`top-bar` 另可设 `compact`：任何宽度下都只剩头像，给动作按钮多、放不下名字的紧凑顶栏用（例如写作工作台）。`sidebar` 不看它。

上方空间不够时菜单由 nb-ui 的定位翻到另一侧（手机宽时侧栏形态的按钮在页面顶上，菜单向下开）。名字超出时单行截断。

## 交互

点按钮或键盘打开菜单；级联子菜单、键盘漫游与焦点归还照 nb-ui `DropdownMenu`。`loading` 时按钮显示进行中并停用（例如退出登录在途）。

## 数据

```ts
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

type AvatarMenuProps = {
    /** 按钮上显示的名字；没给 avatarName 时头像首字也取它 */
    name: string;
    /** 头像首字取自它，例如按钮上写用户名、首字取显示名 */
    avatarName?: string;
    /** 头像地址；显示规则见 SiteAvatar */
    avatarUrl?: string | null;
    /** 按钮的无障碍名称；要包含看得见的名字，例如“账号菜单：linxi” */
    label: string;
    /** 菜单项，原样交给 nb-ui DropdownMenu */
    items: DropdownMenuItemData[];
    placement: "top-bar" | "sidebar";
    /** 默认 false */
    loading?: boolean;
    /** 默认 false；见“布局” */
    compact?: boolean;
};

type AvatarMenuEmits = {
    /** 选了一个叶子项 */
    select: [id: string];
};
```

没有 slots 与 expose。**attribute、`class` 与 `style` 落到触发按钮上**（调用方的定位点写在这里）。按钮另带 `data-nb-site-avatar-menu`。

## 隐藏通道理由

`env:portal`：菜单经 nb-ui `DropdownMenu` 传送到组件树之外，目标位置与表现见它的文档。

## 状态

悬停、按下、进行中与菜单开合的过渡都是 nb-ui `Button` 与 `DropdownMenu` 的，本组件不另加。
