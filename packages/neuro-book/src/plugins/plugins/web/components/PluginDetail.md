---
标签: [state:inject]
别名: ["插件详情", "PluginDetail"]
验证入口: PluginsPage
---

# PluginDetail

插件页（[`PluginsPage`](./PluginsPage.md)）的右栏详情：所选插件的名称、状态、操作与来源。不发请求，操作都经事件交给页面。

## 布局

- 标题行：图标、显示名、一枚主徽标（内置插件是“内置”）；下一行是 id、版本，以及没有待生效启用时的“已禁用”（`data-plugin-disabled-note`）；右边是启用开关与“更多”菜单（固定在此版本或取消固定、卸载）。内置插件与卸载中的插件没有开关与菜单。
- 说明：一段，可选中。
- 状态区（`data-plugin-status-area`，包在 `Collapsible` 里，没有行时收起，收起期间还画着上一次的行）：每种状态一行 `data-plugin-status-row`（种类：`pending`、`banned`、`problem`、`update`、`check-failed`、`incompatible`），顺序同主徽标；第一行是主行（`data-plugin-status-main`），整块只有主行的按钮用实心。待生效的每条变化一行（`data-plugin-pending`）；可更新、检查失败、只有不兼容的新版本同一时刻只画一行（先到先得）。内容在算出那一刻写成文字，收起期间缓存的行不随插件变化。
  - 问题行：标题写个数；有服务端的问题时多一行“服务端的问题截至 …”（`data-plugin-problems-snapshot`，时刻取页面读列表那一刻）；没登记的原因（`data-plugin-not-loaded`）与每条问题（`data-plugin-problem-line`，类别在 `data-plugin-problems`）分段写：标签（`data-plugin-problem-tag`）、什么问题、原因。
  - 更新行：新版本（`data-plugin-update`）、当前版本、上次检查时刻，右边“更新”（`data-plugin-update-run`）；检查失败行写原因，右边“重试”（`data-plugin-retry-check`）。
  - 被封禁时（目标版本被某个启用的市场封禁，`banned`，或重启后没加载的 `notLoaded.bans`）：根带 `data-plugin-banned`（封禁它的第一个市场的 key），启用开关停用并用 `title` 与隐藏的说明解释原因，“固定在此版本”停用，没有更新行；封禁行（`data-plugin-banned-row`）每个封禁一条 `data-plugin-ban-item`（市场 key，写市场名与原因，危险色，可选中），再一条加载状态（三种说法：还在运行写“下次启动起不再加载”；本次启动已因封禁没加载（`notLoaded.code === "banned"`）写“本次启动没有加载这个插件”；卸载中写“已标记卸载”），右边“卸载”（`data-plugin-banned-uninstall`，发 `uninstall`）。
- 属性清单（`DescriptionList`，`data-plugin-props`，内置插件没有）按这个顺序：来源（`data-plugin-origin`；来源是市场时写市场，官方写“官方市场”，第三方写“第三方市场 · 名字”，与安装确认框同一个函数；认不出的索引地址退回通用写法）、代码仓库（`data-plugin-repository`，链接 `data-plugin-repository-link`，只放行 http 与 https）、发布者（`data-plugin-publisher`）、贡献（`data-plugin-contributes`）、版本（本地来源写不参与检查更新；已固定时写“固定在 x”加“取消固定”，`data-plugin-pinned`，发 `pin(false)`，被封禁、别的操作进行中与卸载中时停用；固定没有状态徽标）。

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
    problems: ReadonlyArray<{group: "entries" | "contributions" | "catalogs"; tag: string; what: string; why: string; fromServer: boolean}>;
    /** 页面读列表的时刻，写在“服务端的问题截至”；没读过为 null。 */
    snapshotAt: number | null;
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
