---
标签: [state:inject]
别名: ["插件详情", "PluginDetail"]
验证入口: PluginsPage
---

# PluginDetail

插件页（[`PluginsPage`](./PluginsPage.md)）的右栏详情：所选插件的名称、状态、操作与来源。不发请求，操作都经事件交给页面。

## 布局

- 标题行：图标、显示名、一枚主徽标（内置插件是“内置”）；下一行是 id、版本与其余状态（`status.secondary`）；右边是启用开关与“更多”菜单（固定在此版本或取消固定、卸载）。内置插件与卸载中的插件没有开关与菜单。
- 说明：一段，可选中。
- 被封禁时（目标版本被某个启用的市场封禁，`banned`，或重启后没加载的 `notLoaded.bans`）：根带 `data-plugin-banned`（封禁它的第一个市场的 key），启用开关停用并用 `title` 与隐藏的说明解释原因，“固定在此版本”停用，没有“更新”节；多一节“封禁”（`data-plugin-section="banned"`）：每个封禁一行 `data-plugin-ban-item`（市场 key），写市场名与原因（危险色，可选中），再一行“加载状态”（三种说法：还在运行写“下次启动起不再加载”；本次启动已因封禁没加载（`notLoaded.code === "banned"`）写“本次启动没有加载这个插件”；卸载中写“已标记卸载”）带“卸载”（`data-plugin-banned-uninstall`，发 `uninstall`）。
- 节（没有内容的不画）：待生效、问题（没有登记的原因与每条问题，带个数）、更新（可更新的版本与“更新”、检查失败的原因与“重试”、只有不兼容的新版本时的说明）、来源（安装来源、代码仓库链接、发布者、固定状态；来源是市场时写市场（官方写“官方市场”，第三方写“第三方市场 · 名字”，与安装确认框同一个函数；认不出的索引地址退回通用写法）；本地来源写不参与检查更新）、贡献（摘要一行）。链接只放行 http 与 https。

## 交互

- 开关发 `toggle(enabled)`；菜单项发 `pin(pinned)`、`uninstall`；“更新”发 `update`；失败行的“重试”发 `check-updates`。
- 进行中（`busyKey`）：正在操作的控件保持可聚焦，别的停用；本地来源的“固定”菜单项停用。

## 数据

```ts
type Props = {
    item: PluginListEntry;
    name: string;
    description: string | null;
    status: StatusView;
    problems: ReadonlyArray<{group: "entries" | "contributions" | "catalogs"; text: string}>;
    busyKey: string | null;
    checking: boolean;
    join: (parts: ReadonlyArray<string>) => string;
    timeText: (at: number) => string;
    /** 本地市场 key 与来源记录里的索引地址换成市场（`market-state.ts` 的 `nameOfKey`、`sourceOfUrl`）。 */
    marketNameOf: (key: string) => string;
    originMarket: (url: string) => MarketIdentity | null;
};
// emits: toggle(enabled)、pin(pinned)、uninstall、update、check-updates
```

`data-*` 见 [`PluginsPage.md`](./PluginsPage.md) 的“数据”。菜单项没有自己的属性字段，`data-plugin-pin`、`data-plugin-unpin`、`data-plugin-uninstall` 落在 `#item` 插槽里的文字上。

## 隐藏通道理由

- `state:inject`：经 `usePluginsText()` 取本插件目录的文字。
