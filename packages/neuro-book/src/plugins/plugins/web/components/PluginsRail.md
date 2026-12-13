---
标签: [state:local, state:inject]
别名: ["插件页左栏", "PluginsRail"]
验证入口: PluginsPage
---

# PluginsRail

插件页（[`PluginsPage`](./PluginsPage.md)）的左栏：列出插件、放检查更新与安装入口。只画与发事件，不发请求；选中、忙与失败都在页面。

## 布局

自上而下：滚动的分组列表，一条分隔线，固定的动作区。

- 市场入口：列表最上面一个“市场”按钮（`data-plugins-market-entry`，右边是可用市场的插件总数 `data-plugins-market-count`，读到之前没有），下面一条分割线。选中它时带 `aria-current="true"`，插件条目都不是当前项；它在上下键序列的最前面。
- 分组：“需处理”（页面传入的有问题、被封禁或有可更新版本的第三方插件，有问题的在前，只在非空时出现）、“其余第三方”（`rest`；没有需处理时标题是“第三方”，整个第三方都没有时写“还没有安装第三方插件。”）、“内置”。一个插件在左栏只出现一行：`attention` 与 `rest` 不相交。小标题右边是个数，个数为 0 不写。
- 压平：滚动区只有一个 `TransitionGroup`，组标题（`data-plugin-group-title`，值在 `data-plugin-group-title-of`；`role="presentation"`）、空态行与插件行是同一列的子项，key 是插件 id。插件换组时位置变了的行与标题滑过去（`--motion-move`），位置没变的不动；离开的行脱离文档流再淡出。组与组之间的空由标题的上边距给。
- 条目：图标、显示名、行尾定宽一格主状态图标（页面按 `plugin-status.ts` 算出；没有主状态时空着）；当前项带 `aria-current="true"`。`data-plugin-group` 在行自己身上（值是 `attention`、`third-party`、`builtin`）。需处理组的行在图标前多一格读数（`data-plugin-readout`）：可更新写目标版本，有问题写条数，封禁只有图标。状态文字在 `title` 与读屏描述里；`aria-describedby` 指向所属组标题与状态文字。每行等高，名字放不下截断。
- 动作区：与列表同一条左缘与图标列的左对齐 ghost 按钮。有可更新插件（`updatableCount > 0`）时出现“全部更新”，个数是 info 徽标（`data-plugins-update-all-count`），进行中转圈并写“正在更新…”；常驻的“检查更新”（进行中转圈，写“正在检查…”）与缩进到文字起点的上次检查时间；“安装插件…”。

## 交互

- 点条目发 `select`，点“市场”发 `select-market`。键盘：上下键、Home、End 在“市场”与所有插件行之间按屏幕上的先后移动并选中，只有当前项（`tabindex="0"`）在 Tab 序列里。
- 动作区的按钮发 `install`、`check-updates`、`update-all`；`busy` 为真时停用（正在进行的那个保持原样）。
- `focusCurrent()`（expose）：把焦点放到当前项在序列里的那一行，卸载后与重试成功后页面用它。

## 数据

```ts
type Props = {
    /** 需处理的第三方插件；与 rest 不相交 */
    attention: ReadonlyArray<PluginListEntry>;
    /** 其余第三方插件 */
    rest: ReadonlyArray<PluginListEntry>;
    builtin: ReadonlyArray<PluginListEntry>;
    statuses: ReadonlyMap<string, StatusView>;
    nameOf: (item: PluginListEntry) => string;
    current: string;
    updatableCount: number;
    checkedAtText: string;
    checking: boolean;
    updatingAll: boolean;
    updatingId: string | null;
    busy: boolean;
    marketSelected: boolean;
    /** 可用市场的插件总数；还没读到为 null。 */
    marketCount: number | null;
};
// emits: select(id)、select-market、install、check-updates、update-all；expose: focusCurrent
```

`data-*`：`data-plugins-market-entry`、`data-plugins-market-count`、`data-plugins-rail`、`data-plugin-group-title`、`data-plugin-group-title-of`、`data-plugins-empty`、`data-plugin-row`、`data-plugin-group`（在行上）、`data-plugin-status`、`data-plugin-readout`、`data-plugins-update-all`、`data-plugins-update-all-count`、`data-plugins-check`、`data-plugins-checked-at`、`data-plugins-install-open`。

## 隐藏通道理由

- `state:local`：只有根元素的引用，用来找当前行。
- `state:inject`：经 `usePluginsText()` 取本插件目录的文字。
