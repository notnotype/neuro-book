---
标签: [state:local, state:inject, env:portal, env:global]
别名: ["插件页", "插件管理", "Plugins"]
---

# PluginsPage

设置窗口里“插件”分区的页面（[`runtime/plugin-install.md`](../../../../../../../docs/specs/runtime/plugin-install.md) 与 [`runtime/plugin-sources.md`](../../../../../../../docs/specs/runtime/plugin-sources.md)）：`nbook.plugins` 贡献的 fill 布局页面（`web/plugin.ts` 的 `layout: "fill"`，页面自己占满内容区、右栏自己滚），只在“用户”标签下可用。左右两栏：左栏列出第三方与内置插件并放检查更新、全部更新与安装入口，右栏是所选插件的详情。安装来源有服务端上的文件夹、`.nbook.zip`、`owner/repo`、GitHub 地址、`git+https://…#v1`，也可以把文件夹或插件包拖进页面；先取得、再预览、确认后才安装。所有改动都在下一次启动 NeuroBook 后生效：右栏底部常驻说明，有待生效的变化时写出它，服务端有重启托管者时提示行里给“立即重启”。

本组件只编排（请求、忙与失败的处理、选中与焦点），画法在并列的几个组件里：[`PluginsRail`](./PluginsRail.md)（左栏）、[`PluginMarketPage`](./PluginMarketPage.md)（右栏的市场页）、[`PluginDetail`](./PluginDetail.md)（右栏）、[`PluginInstallDialog`](./PluginInstallDialog.md)（安装对话框）、[`PluginConfirmDialog`](./PluginConfirmDialog.md)（确认框）。状态的判断与文字（主徽标的顺序、来源与贡献摘要的写法）在 `../plugin-status.ts`，左栏与右栏共用；市场的请求与搜索状态在 `../market-state.ts`（`useMarkets`），页面持有它。

## 布局

页面根是一个容器（`container-type: inline-size`），内容宽度按它而不是视口：

1. 左栏（定宽，右边一条竖线）：自上而下是“需处理”（有问题、被封禁或有可更新版本的第三方插件，有问题的在前）、“其余第三方”（没有需处理的时候叫“第三方”，一个第三方插件也没有时写“还没有安装第三方插件。”）、“内置”；一个插件在左栏只出现一行；底部固定一个动作区：“全部更新”（有至少一个可更新插件时出现，哪怕只有一个，按钮上写个数）、“检查更新”、上次检查的时刻（没查成过写“还没检查过”）、“安装插件…”。顶部没有占位。
2. 右栏：自上而下是安全模式说明行（警告色）、页面的失败说明区、所选插件的详情、底部常驻的提示行（生效时机、“立即重启”与最近一次操作的结果）。服务端的问题截至何时写在详情的问题行里，不另设说明行。提示行固定高度、单行省略，完整文字在 `title`；有待生效的变化时带 `data-plugins-restart-pending`。
3. 页面不到 600px 宽时左栏收起，右栏顶部换成一块：下拉选插件，旁边是“安装”，下面是上次检查时刻、“全部更新”与“检查更新”。
4. 拖入的覆盖层：拖着文件经过设置窗口时盖住页面，虚线框加“松开以安装插件”，不收指针事件。

内置插件在左栏标“内置”，右栏只有名称、id、版本、说明，没有任何操作。

## 状态与徽标

一个插件同时命中几种状态时，左栏条目与右栏标题行只画一枚主徽标，其余写进右栏的状态区，每种状态一行（`data-plugin-status-row`），行尾的主状态那一行带 `data-plugin-status-main`，只有它的按钮是实心。顺序是开发者定的：待生效、已封禁（目标版本被市场封禁，进“需处理”）、问题、可更新、检查失败、只有不兼容的新版本。固定不是状态：左栏与头部都不写，只在详情的属性里写。颜色分工：info 只表示可更新；warning 表示待生效与旧副本；danger 表示问题与封禁；accent 只给选中、主按钮与链接。左栏条目只在行尾画一格图标，文字写在 `title` 与读屏描述里；条目带 `data-plugin-status`（主状态的种类，没有则无该属性）。已禁用不是主徽标的候选，只在标题下一行写“已禁用”。

## 交互

- **选中**：点左栏条目选中，右栏换成它（淡入淡出）。首次读到列表时明确选中第一个第三方插件，没有时选第一个内置插件；之后列表怎么变都不换用户正在看的插件，选中的插件不在新列表里了（别的会话卸载、重启后被删）才按卸载后的同一规则换成它的邻居。键盘：上下键、Home、End 在“市场”与所有插件行之间按屏幕上的先后移动并选中，只有当前项在 Tab 序列里。
- **安装**：点“安装插件…”（或窄屏的“安装”）、把文件夹或插件包拖进页面、在对话框里“选择文件夹…”，都打开安装对话框（`PluginInstallDialog`）。来源为空时只把焦点放进输入框。否则先调 `stage`：本地路径原样交回，远程来源取到暂存区交回 `upload`；取得期间提交按钮换成“正在获取…”，点它（或“取消获取”、Esc）放弃获取，输入框保留文字、焦点回输入框，已暂存的上传随之删掉。取得成功后对暂存的上传或路径调 `inspect`：
  - 失败：原因写在安装对话框里（来源失败码有自己的文字，限流带恢复时刻），框不关；
  - 成功：安装对话框先关，等它收起（`closed`）再打开确认框，两个模态不叠放。`stage` 给的一句提示（`hint`，例如本机路径盖住了 `o/r` 的写法）不论哪种来源都写在确认框来源一行下面（`data-plugin-confirm-hint`）。
- **外部链接**（plugin-sources 输出 22 到 24、plugin-marketplace 输出 17）：窗口里的 `links` 入口收到合格的链接后经 `nbook.settings.open` 把链接原文放进 `focus` 交来；页面在列表读到之后取走并重新解析，只做预填，不暂存、不预览、不安装、不添加市场：安装链接打开安装对话框、输入框填规范写法、框里多一行“来自外部链接，确认来源可信再安装”（`data-plugin-install-link`），初始焦点放“取消”；这行说的是这个框由外部链接打开，用户改了来源它仍在，框关闭时收起，关框时输入框里的来源（链接预填的与手动输入的）一并清空，再手动打开是空框；交给确认框的那次关闭不清，取消确认后能直接再提交。添加市场的链接切到“市场”，由 [`PluginMarketPage.md`](./PluginMarketPage.md) 的添加框接手。页面正忙（获取、上传、确认、安装、更新、市场操作在进行，确认框、卸载框、重启框开着，或安装框、添加框里已有输入，或市场页的移除确认框开着）时丢弃这条链接并发“正在处理别的插件操作”；两个框开着但里面是空的不算忙，照常预填。读列表失败时链接留着，重试成功后再接。
- **确认框**（`PluginConfirmDialog`；安装、升级、降级、更换来源、一键更新与“全部更新”停下时是同一个框）：写明插件 id 与版本（升级、降级写“旧版本 → 新版本”）、发布者、来源、代码仓库、贡献摘要，以及需要留意的变化（来源与仓库地址变了在原行上划掉原值；其余分三层：本地改动与降级的数据提示、新增服务端代码或 Agent 工具、重启后受阻的插件与没核对的插件；是哪几件由 `nbook/plugin-platform/shared/update-reminders` 的 `remindersOf` 判断，与命令行共用）。框是 `AlertDialog` 加 `run`：“取消”（`data-alert-cancel`，初始焦点在它上面）与“安装、升级、降级、更新来源”（`data-alert-confirm`），都在 `[data-plugin-confirm-dialog]` 之下；确认后在框里等结果：进行中框保持打开（Esc 与“取消”都关不掉），成功后重读列表、重读期间仍是进行中（不能再确认）、读完才关框，失败原因写在框里（`data-alert-failure`）；取消时页面暂存或上传的文件夹随之删掉。
- **拖入或选择文件夹**（只在给了上传客户端时）：过程里安装对话框开着，上传进度与失败都写在它里面：
  - 拖动里有文件（`types` 含 `Files`）才算；落点是设置窗口里的任何位置，经过时 `preventDefault`、`dropEffect` 设 `copy`、显示覆盖层；落在设置窗口以外时 `dropEffect` 设 `none`，松手说明“拖到插件页的内容区”。
  - 恰好一个 `.nbook.zip` 插件包或一个文件夹才收，别的在上传之前就说明；收集时就查文件数、总大小、单个文件大小与路径规则，任何深度的 `node_modules` 与 `.git` 不收。通过后一个请求上传（“正在上传 N%”，期间提交与“选择文件夹…”停用），成功后对上传的文件夹调 `inspect`，之后与别的来源同一个确认框，来源一行写“拖入的文件夹 名字（N 个文件，大小）”或“拖入的插件包 名字（N 个文件）”。
  - 上传、预览或确认框开着时再拖入：说明“正在处理上一个文件夹”，不理。上传失效（`path-rejected`）写“上传的文件夹已经失效，重新选择或拖入”。
  - 清理：取消预览、预览失败时页面请求删除上传；页面离开（卸载、`pagehide`）时用 `keepalive` 请求删除；发出安装请求之后页面不再删，由服务端在安装结束时删。
- **市场**：左栏最上面的“市场”入口选中时右栏是市场页（`PluginMarketPage`，`selected` 取 `@market`）。页面挂载时读一次市场列表（`markets.list`）；打开市场页不联网刷新，只按本地缓存重新搜一次（市场只在每天的检查与手动刷新时联网）。刷新、移除、停用或启用官方市场之后页面重读插件列表（封禁可能变了）。写操作（添加、移除、停用、启用、刷新）与从市场安装互斥：刷新或别的写操作进行中，市场页的这些按钮停用，悬停说明写出原因（`marketBlockedReason`）。市场页上的失败（刷新、停用或启用官方市场、从市场安装的取得与预览）写在市场页标题行的固定位置（`market.notice`），不走页面顶部的失败说明区、不滚动页面；添加与移除的失败写在各自对话框里。从市场安装的取得阶段可以取消（结果行上的按钮变成“取消获取”，同安装对话框的取消口：中止请求、删掉暂存）。
- **从市场安装或更新**：结果里的“安装”“更新到”用来源写法 `<市场 key>:<插件 id>` 走与别的来源同一条 `stage`、`inspect`、确认框、`install` 的路径（`stageAndPreview`）；取得期间那一行的按钮转圈。确认后停在市场页，重新搜索，结果里的“已安装”随之变化，不跳去详情。
- **被封禁的插件**：左栏状态写“已被 市场名 封禁：原因”，右栏详情见 `PluginDetail`；开关停用、卸载照常。市场名一律走 `plugin-status.ts` 的 `marketDisplayName`：官方写“官方市场”，第三方写索引自称的名字，没有名字写 key；来源一行走 `marketOriginText`（官方“官方市场”，第三方“第三方市场 · 名字”，详情与安装确认框相同）。
- **检查更新**：点“检查更新”调 `checkUpdates`，进行中按钮写“正在检查…”、别的写控件停用；完成后更新“上次检查”（每次检查之后都更新，包括没有可检查的插件，例如全部固定时）、重读列表，提示行写结果（“检查完成，N 个可更新”或“检查完成，都是最新兼容版本”）。距上次手动检查不满一分钟时服务端不联网（`throttled`），但固定或取消固定之后的下一次不受这个间隔限制。检查失败写在各插件自己的结果里，右栏状态区的检查失败行显示失败原因与“重试”。
- **更新单个插件**：右栏状态区可更新行的“更新”按钮调 `stageUpdate` 重新求最新兼容版本，再 `inspect`。没有任何提醒时直接 `install`，不弹确认框；有提醒时停在确认框，按钮写“升级”；服务端说已是最新时提示行写一句并重读列表。进行中左栏条目与按钮转圈。装完这个插件的检查结果随目标版本变化而作废（右栏不再有可更新行）。
- **全部更新**：按左栏顺序逐个更新；没有提醒的直接装，停在需要确认的插件处：右栏切到它，确认框正文末尾写进度（“已自动更新 N 个；升级后继续更新其余 M 个”），“升级”后接着做其余的，“取消”则停止、其余保持原版本（提示行写“已停止全部更新，其余 M 个保持原版本”，暂停那个暂存的上传删掉）。某个更新失败时也停下，原因写在失败说明区，其余不再更新。页面离开时进行中的取得与预览中止，刚暂存的上传删掉，不再安装。全部完成后提示行写“已完成全部更新（共 N 个）”。
- **固定与取消固定**：右栏“更多”菜单里“固定在此版本”或“取消固定”，调 `setPinned`，成功后重新读列表（固定后检查结果作废，以服务端为准），提示行写一句。本地来源的插件菜单项停用。
- **启用开关**：调 `enable` 或 `disable`。进行中只停用别的写控件，正在操作的开关保持可聚焦，重复切换被忽略。开关的值是登记表里的用户状态，与“重启后启用”“重启后禁用”一起看。
- **卸载**：“更多”菜单里的“卸载”打开确认框（`AlertDialog` 加 `run`），确认按钮是危险色，在框里等结果，失败原因由它写在正文里。成功后选中同组里的下一个插件（没有则上一个，再没有则左栏第一个别的条目），框收起后焦点放到它的左栏条目；失败后重读的列表里这一行已在卸载中时，焦点同样放到左栏条目，不落到 body。
- **立即重启**（只在有待生效变化且 `restart.available` 时有按钮）：点按钮先不带 `force` 调 `restart`。成功：按钮换成“正在重启”并停用，之后一直如此，别的写控件同样停用；提示行文字同时换成“正在重启”（live region），焦点移到提示行。得到 `work-running`：弹确认框列出在跑的工作，“取消”只关框，“仍然重启”带 `force: true` 再调，失败原因写在框里。得到 `restart-unavailable`：失败说明区写原因并重读列表，按钮随之收起。
- 任一写操作进行中时，别的写控件都停用，不发起第二个写操作；看别的插件（选中）不是写操作。
- 失败码是 `unknown-outcome`、`not-installed`、`uninstall-pending`、`already-installed` 时（列表可能已过时），写出原因之后重新读列表。读取列表失败时原位显示原因与“重试”，重试成功后焦点到左栏的当前条目。
- 重新读列表期间完成了写操作时再读一次，只采用最新一次读取的结果。
- 已知限制：页面级失败说明区（拖入出错、行内操作失败）出现时在右栏滚动区里把详情推下去，旧单栏页也是这样，只在这类少见的失败时出现；市场页的失败不走这里（见“市场”）。
- 列表连接：英文按 `Intl.ListFormat`，中文一律用“、”（中文的 `ListFormat` 在最后一项前加“和”且不加空格，项以数字或英文起头时读成“和1 个视图”）；贡献摘要连接后首字母大写。

文字选择：失败原因、插件说明、来源与路径可选（见 nb-ui 开发规范的“文字能否选中”）。

## 数据

```ts
import type {WindowPlugins} from "nbook/shared/host";
import type {DisplayLocale} from "nbook/shared/localized-text";
import type {PluginMarkets, PluginsRegistry} from "../../shared/contracts";
import type {FolderUploadClient} from "../folder-upload";

type Props = {
    /** `nbook.plugins/registry` 合同（v8）的方法（浏览器入口经 `context.remote.use` 取得的客户端）。必填。 */
    registry: PluginsRegistry;
    /** `nbook.plugins/markets` 合同（v1）的方法；市场页的读写、搜索都经它。必填。 */
    markets: PluginMarkets;
    /** 显示语言，只用来按语言连接列表（`Intl.ListFormat`）；文字经注入的翻译端口取，两者由宿主从同一个语言来源给。必填。 */
    locale: DisplayLocale;
    /** 本窗口的插件问题与变化通知（宿主能力 `window.plugins` 的那两项）；不给时只显示 `list` 带来的服务端问题。 */
    windowPlugins?: Pick<WindowPlugins, "problems" | "onChange"> | null;
    /**
     * 上传文件夹的客户端（`../folder-upload`）：`upload(folder, {signal, onProgress})` 与 `discard(id, {keepalive})`。不给时页面没有“选择文件夹”与拖入，
     * 只能输入服务端上的路径。上传的请求由它发，页面自己不发。
     */
    folderUpload?: FolderUploadClient | null;
    /** 打开设置窗口时带来的 `focus`：外部链接原文（`nbook://…`）。列表读到（`ready`）后用 `takeFocus()` 取走，再经 `parsePluginLink` 严格解析一次；不合格就当没有。 */
    focus?: string | null;
    /** 页面上下文的 `takeFocus`：取走并清空 `focus`。 */
    takeFocus?: () => string | null;
    /** 页面忙、没法接外部链接时发一条工作台通知；不给（Lab、测试）时写在提示行的结果说明里。 */
    notifyBusy?: () => void;
};
```

没有 emits、slots、expose；attrs 落在根上。给 e2e 与测试用的 `data-*`（同一个属性在对应组件的 `.md` 里也有）：

- 页面根：`data-plugins-page`、`data-plugins-state`（`loading`、`failed` 或 `ready`）、`data-plugin-drop`（拖入的覆盖层）；读取失败的说明 `data-plugins-load-failure`，其中的“重试”`data-plugins-retry`；安全模式说明 `data-plugins-safe-mode`；失败说明区 `data-plugin-problem`（失败码，没有失败时没有这个属性；安装对话框开着时同一时刻只有对话框里那一处带它）；提示行 `data-plugins-restart`，其中的结果文字 `data-plugins-live-note`，“立即重启”`data-plugins-restart-now`（请求成功后另带 `data-plugins-restarting`），工作确认框里的列表 `data-plugins-restart-work`。
- 窄页面顶部：`data-plugins-narrow-picker`、`data-plugin-picker`、`data-plugin-open-install-narrow`、`data-plugin-update-all-narrow`、`data-plugin-check-narrow`。
- 左栏：`data-plugins-market-entry`（市场入口，选中时 `aria-current`）、`data-plugins-market-count`、`data-plugins-rail`；组标题 `data-plugin-group-title`（值在 `data-plugin-group-title-of`：`attention`、`third-party`、`builtin`）；条目上的 `data-plugin-group` 是它所在的组；需处理组条目的读数 `data-plugin-readout`；第三方为空时的说明 `data-plugins-empty`；条目 `data-plugin-row`（id）、`aria-current="true"`（当前项）、`data-plugin-status`（主状态种类）；动作区 `data-plugins-update-all`、`data-plugins-check`、`data-plugins-checked-at`、`data-plugins-install-open`。
- 右栏详情：`data-plugin-detail`（id）、`data-plugin-source`、`data-plugin-display-name`、`data-plugin-description`、`data-plugin-primary-badge`（种类）、`data-plugin-builtin-badge`、`data-plugin-disabled-note`、`data-plugin-toggle`、`data-plugin-more`（菜单项的文字上有 `data-plugin-pin`、`data-plugin-unpin`、`data-plugin-uninstall`）、`data-plugin-status-area`、`data-plugin-status-row`（种类）、`data-plugin-status-main`、`data-plugin-props`、`data-plugin-pending`（种类）、`data-plugin-not-loaded`（码）、`data-plugin-problems`（类别）与 `data-plugin-problem-line`、`data-plugin-problem-tag`、`data-plugin-problems-snapshot`、`data-plugin-update`（最新版本）、`data-plugin-update-run`、`data-plugin-update-error`（码）、`data-plugin-retry-check`、`data-plugin-incompatible`（版本）、`data-plugin-origin`（来源种类）、`data-plugin-repository`与`data-plugin-repository-link`、`data-plugin-publisher`、`data-plugin-pinned`（属性清单里的固定行，只在已固定时有）、`data-plugin-pinned-unpin`、`data-plugin-contributes`、`data-plugins-restart-pending`（页脚，有待生效的变化时）。
- 右栏详情的封禁：`data-plugin-banned`（详情根，值是市场 key）、`data-plugin-ban-item`（市场 key）、`data-plugin-banned-uninstall`；`data-plugin-origin` 的值在来源是市场时为 `market`。
- 市场页：见 [`PluginMarketPage.md`](./PluginMarketPage.md) 的“数据”。
- 安装对话框：`data-plugin-install-dialog`、`data-plugin-path`、`data-plugin-install`（提交）、`data-plugin-staging`（取得中，替代提交）、`data-plugin-install-close`、`data-plugin-install-link`（来自外部链接的提示）、`data-plugin-choose-folder`、`data-plugin-folder-input`、`data-plugin-staging-status`、`data-plugin-upload-progress`。
- 确认框：`data-plugin-confirm-dialog`（取消与确认是它自带的 `data-alert-cancel`、`data-alert-confirm`，用 `[data-plugin-confirm-dialog] [data-alert-confirm]` 定位）、`data-plugin-confirm-publisher`、`-version`、`-origin`（与 `-origin-kind`）、`-market`（`official` 或 `third-party`，只在从市场装时有）、`-market-publisher`、`-repository`、`-contributes`、`-origin-was`（划掉的原来源）、徽标 `-origin-changed`、`-repository-changed`，三层提醒 `-layer`（`danger`、`scope`、`blocked`，各带读屏用的 `aria-label`）与其中的 `-downgrade`、`-modified`、`-added`（`server` 或 `tools`）、`data-plugin-confirm-pause`（全部更新的进度）、`data-plugin-preview-source`、`data-plugin-confirm-hint`、`data-plugin-preview-blocked`、`data-plugin-preview-blocked-item`、`data-plugin-preview-unchecked`。
- 卸载确认框：`data-plugin-uninstall-dialog`（按钮是 `[data-plugin-uninstall-dialog] [data-alert-confirm]`、`[data-plugin-uninstall-dialog] [data-alert-cancel]`，失败原因是 `[data-plugin-uninstall-dialog] [data-alert-failure]`）。重启确认框：`data-plugins-restart-dialog`。

## 状态

- **加载中**：列表的位置是转圈与“正在读取插件…”（`role="status"`、`aria-busy`），约 200ms 后才出现，读得快时不闪。
- **读取失败**：列表的位置是原因与“重试”（`role="alert"`），不画两组。
- **空**：没有第三方插件时“第三方”一组只有一句说明，右栏是第一个内置插件；内置插件一组总有内容。
- **进行中**：见“交互”；停用的控件按 nb-ui 的停用外观。
- **安全模式**：安全模式说明行；第三方插件的右栏写一行“安全模式未加载”（不算问题，条目没有徽标），开关与“卸载”照常可用（写登记表，下一次启动生效）。
- **重启中**：请求成功之后，“立即重启”显示“正在重启”并停用，页面里别的写控件也停用；没有退出这个状态的路径，它在窗口整页重新加载时随页面结束（重启后窗口停在“服务端已重启”页时，页面被失败页取代）。按钮的进行中与停用沿用 `Button` 的 `loading`，不另加过渡。
- **卸载中**：只有“重启后卸载”，右栏没有开关与菜单，不算“需处理”，也不检查更新。

## 隐藏通道理由

- `state:local`：列表、读取状态、输入框、三个确认框的开合与预览、进行中的操作与最近一次失败。
- `state:inject`：经 `useText()` 取宿主注入的翻译端口，页面的文字在本插件的目录（命名空间 `nbook.plugins`，`../../locales/`），路由失败码与不认识的码的文字在宿主目录（`nbook.host`）；语言随端口切换，不重新挂载。没有宿主注入时得到 nb-ui 的缺省端口，那里没有本插件的目录，只显示键名，所以测试与 Lab 场景要注入登记了本插件目录的宿主引擎端口。
- `env:portal`：来自 `ModalDialog`（安装对话框）与 `AlertDialog`（确认、卸载与重启三个框）和 `DropdownMenu`（右栏的“更多”）。
- `env:global`：挂载期间在窗口上监听 `dragover`、`dragleave`、`drop`（拖入的落点判断与兜底拦下浏览器的缺省动作）与 `pagehide`（页面离开时删上传）；卸载时都移除。

## 注意事项

- 读写都经属性传入的 `registry` 发出，它是调用方给的、可替换的入口，不是组件自己伸出去的通道。
- 失败说明的原因是按失败码的固定文字；补充信息只在能补充时（清单无效、路径不能用、复制失败、缺入口文件、登记表失败、不兼容、版本的旧目录还在使用中，以及不认识的码）显示：有出错字段时只列出错字段，没有时显示服务端的一句 `detail`，文件系统错误只带错误码。路由层的失败码（连不上、超时、结果未知等）用宿主目录的文案、不列服务端详情；不认识的码显示宿主的未知码文案（附上码）并列出服务端详情（[`ui.i18n`](../../../../../../../docs/specs/ui/i18n.md) 输出 13）。
- 升级的确认框按预览的 `blocked` 列出重启后会受阻的插件、受阻的入口与原因（版本不在范围内时写出范围），`unchecked` 单独一行写“没有核对”；两者都不挡确认。列表按界面语言连接。
- 安装确认框、卸载确认框与重启确认框都是 `AlertDialog`，用 `run` 在框里等结果，进行中与失败原因由它管（w00063 的规范：确认后要等结果的确认框不用 `ModalDialog` 加 `busy` 另起写法）；安装对话框要输入来源，是 `ModalDialog`。`AlertDialog` 没有页脚状态行，“全部更新”的进度写在确认框正文末尾。
- 一个插件在左栏只有一行：不关心它在哪一组时用 `[data-plugins-rail] [data-plugin-row="…"]`，要限定组时写 `[data-plugin-row="…"][data-plugin-group="…"]`（`data-plugin-group` 在条目自己身上，不在祖先上）。

## 不支持

压缩包只收 `.nbook.zip` 插件包（一次一个，由服务端解包；别的压缩包不收）；上传的符号链接是目标内容（浏览器读不出是不是链接）；不能让上传脱离页面（页面关掉上传就断，后台任务另做）；桌面的原生文件夹选择器不接入（桌面也用上面的“选择文件夹…”）；不提供删除私有数据的卸载选项；不显示正常运行的入口与插件贡献了什么（只列问题）；不显示在作品里（项目实例）运行的入口的状态；不提供“立即重启”以外的重启入口，重启后窗口的恢复在窗口宿主（browser-host 输出 13）而不在本页；安全模式的标识只在本页，工作台上常驻的安全模式标识（规范输出 7 的“持续显示”）不在本组件。
