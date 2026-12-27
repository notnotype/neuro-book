---
标签: [state:inject]
别名: ["书架页", "书房"]
---

# BookshelfPage

没有打开作品时的首页（[书架页](../../../../../../../docs/specs/workbench/bookshelf.md) 输出 1 到 8）。直接压在窗体底纹上，内容列至多 1120px 宽、居中。自上而下：

- 窗口顶端（只在桌面窗口里有高度）：一条与窗口按钮同高的透明行，带 `data-desktop-titlebar="plain"`，是整个窗口的拖动区域（[窗口外框](../../../../../../../docs/specs/runtime/browser-host.md) 输出 12“页面自己的标题栏”），窗口按钮浮在页面底纹上；滚动时它留在顶端。普通浏览器里高度为 0。
- 标题栏：品牌标志与字标后接“· 书房”；右侧先是插件交来的书架头部入口（`entry`，例如扫榜），再是一个齿轮按钮（打开设置窗口；窗口开着时画成按下：灰底、正文色）紧挨在头像位左边。头像位画 `account` 交来的组件（账号插件的头像按钮，点开登录、资料与退出）；没有账号插件时是一枚不可点的占位，提示“个人资料尚未开放”。切换主题、明暗、界面语言在命令面板与设置窗口里，作品目录在设置窗口的“作品”分区里改。
- 案头 [`ShelfDesk`](ShelfDesk.md)：统计、最近写到、看板娘；空书架时是问候。
- 书架：标题“书架 N 部”，右侧视图切换（卡片、列表）、排序（最近编辑、书名、字数）、“打开已有作品…”与“新建作品”；有插件贡献开书引导（`opening`）时，“新建作品”旁边多一颗“一起开书”。下面是 [`ShelfCards`](ShelfCards.md)（卡片，空书架时是两张待写的书）或 [`ShelfList`](ShelfList.md)。

带场景的主题（书房）下，整页铺场景图，上面罩一层页面底色（`--bg-main` 的 62%），场景钉在视口上；高对比度偏好下不画（[`theme/skins.md`](../../../../../../../docs/specs/theme/skins.md) 输出 14）。

宽度不足 720px 时只用列表视图，视图切换不显示；空书架时不论视图都显示两张待写的书。加载中显示骨架，骨架外的容器带 `aria-busy="true"` 与一句给读屏的“正在读取书架”（`role="status"`）；首次取数失败显示原因与“重试”。

文字选择：整页不可选，读取失败的原因（`role="alert"`）仍可选（见 nb-ui 开发规范的“文字能否选中”）。

## 数据

```ts
type Props = {
    status: "loading" | "ready" | "error";
    error?: string;
    items: ReadonlyArray<ShelfItem>;
    now: string;
    view: "cards" | "list";
    sort: "recent" | "title" | "words";
    activeId: string | null;
    /** 作品目录，书架末尾“新建作品”占位上写它。 */
    library: string;
    /** 空书架里是否有“体验样书”那一张（模板服务列得出示例书），以及它正在装入。原样交给 `ShelfCards`。 */
    sample?: boolean;
    sampleBusy?: boolean;
    /** 一部作品的封面图地址；没有封面为 null。 */
    coverSrc: (item: ShelfItem) => string | null;
    /** 本页的设置窗口开着（公开状态 `nbook.settings/windowOpen`）：齿轮画成按下（`aria-pressed`）。缺省 false。 */
    settingsOpen?: boolean;
    /** 叠在案头看板娘上的贡献组件，原样交给 `ShelfDesk`；缺省 null。 */
    companion?: Component | null;
    /** 右上角的头像位（`projects.account`）；没有为 null，画一枚不可点的占位。 */
    account?: Component | null;
    /** 书架头部、齿轮左侧的插件入口（`projects.shelf-entry`）；缺省 null，不占位。 */
    entry?: Component | null;
    /** 有插件贡献“一起开书”（`projects.opening`）：工具行多一颗按钮。缺省 false。 */
    opening?: boolean;
};
type Emits = {
    "update:view": [view]; "update:sort": [sort]; "update:activeId": [id: string];
    continue: [id: string]; open: [id: string]; "open-new-window": [id: string]; edit: [id: string]; export: [id: string]; remove: [id: string];
    create: []; "create-sample": []; "add-existing": []; guide: []; retry: [];
    /** 点了“一起开书”。 */
    "start-opening": [];
    /** 点了齿轮。 */
    "open-settings": [];
};
```

`focusShelf()`（expose）：焦点回到书架（卡片视图的列表框、列表的第一行；书架空了时是“新建作品”）。`focusOpening()`（expose）：焦点回到“一起开书”。根节点带 `data-bookshelf-page`；按钮 `data-shelf-create`、`data-shelf-opening`、`data-shelf-add`、`data-shelf-settings`。

## 隐藏通道理由

`state:inject`：经 `useText()` 取宿主注入的翻译端口，界面文字都在本插件的目录（命名空间 `nbook.projects`，`../../locales/`）；语言随端口切换，不重新挂载。没有宿主注入时得到 nb-ui 的缺省端口，那里没有本插件的目录，只显示键名，所以测试与 Lab 场景要注入登记了本插件目录的宿主引擎端口。

## 不支持

不取数、不开窗口：数据与动作由 [`BookshelfHost`](BookshelfHost.md) 接页面模型。
