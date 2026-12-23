---
标签: [state:local, state:inject, env:portal]
别名: ["服务商与模型", "模型服务设置", "Providers and Models"]
---

# ProvidersPage

设置窗口“服务商与模型”页的第一段“服务商”（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 1 到 12、15 到 19）：接上一家、换密钥、挑模型、测模型、去掉一家。它是页面，不是宿主：数据与写入全在数据模块（`web/models-store.ts`，与“谁来做”共用一份），组件只读它的快照、调它的方法，写失败交给窗口通知（`reportWriteFailure`）。设置窗口给的页面上下文由 `web/pages.ts` 拆成 `writable`、`reportWriteFailure`、`focus` 与 `takeFocus` 几个属性，页面组件只吃普通的属性。改了就写，没有“未保存”状态。

## 布局

- 一组（[`SettingsGroup`](../../../../ui/settings/SettingsGroup.md)）：标题“服务商”，右边是“全部模型”与“接上一家”；下面一张卡片，一家一行（[`ProviderEntry`](ProviderEntry.md)），点开后详情（[`ProviderDetail`](ProviderDetail.md)）就地展开，同时只展开一家。
- 名字与图标（[`ProviderHeader`](ProviderHeader.md)）放在详情的“更多”里，“去掉”在详情最下面。
- “全部模型”把卡片里的内容换成 [`AllModelsView`](AllModelsView.md)，按钮换成“回到服务商”。
- “接上一家”在名单上面多一张卡片，里面是 [`ConnectPanel`](connect/ConnectPanel.md)（`inline`）；开着时标题在这张卡片上，两个按钮收起。
- 高度随内容，由设置窗口滚动。

## 交互

- 第一次挂载时让数据模块订阅快照（`start()`）并读模板表（地区与内置图标取自它）；拿到第一份快照之前写“读取中”。
- 第一次拿到快照时展开第一家；展开着的那家被删（包括别处删的）时都收着。点展开着的那一行是收起。
- 模型行经数据模块的选用数据读（`loadRows`、`rowsOf`）：展开一家时读它的行，这家的 `modelsRevision` 变了才重读。
- 接上一家：步子与对话旁的面板相同（[`models/connect.md`](../../../../../../../docs/specs/models/connect.md)），状态是设置页自己的一份，关掉窗口再打开时填到一半的还在。接通后主力已经有模型就不改它，直接收起、展开新接上的这家、焦点到它那一行；主力还空着时停在选模型那一页，点“开始用”绑上了才收起。一家都没有时自己打开，没有“先不接”；接到一半时这家已经写进设置、出现在下面，卡片不因此收起。
- 用 ChatGPT 登录（输出 23）：模板表里有能添加的 `chatgpt` 时，“别的接法”里“ChatGPT 账号”能点；点了添加这家（已经有登录型的就用它）、收起“接上一家”、展开它、焦点到登录按钮。登录（`login`）拿到授权地址后交给 `openExternal`，返回 `blocked` 时把地址交给详情显示成链接；取消与退出走 `cancelLogin`、`logout`，同一家的请求在途时不再发；退出没能确认注销时把说明交给详情，再登录或这家没了时去掉。
- 复制一份（`duplicateProvider`）：成功后展开副本、焦点到它那一行；`partially-applied` 时同样展开副本，并经窗口通知说密钥没复制成功。改名（`updateProvider` 的 `name`）的重名由 `ProviderHeader` 先挡；换图标（`setIcon`）失败的原因回到图标面板。
- 模型的“编辑模型”与“手动加一个”打开 [`ModelEditDialog`](ModelEditDialog.md)，保存成功才关（保存后焦点落到 body 上时，例如“缺上下文窗口”的按钮已随补上窗口摘掉，就放到这一行的启用框——等这一行的行数据重读回来、不再缺窗口之后再放）；“挑模型”打开 [`ManageModelsDialog`](ManageModelsDialog.md)。两个都是不挡页面的浮动窗口，各只有一个实例：同一个模型（或同一家）再点只把窗口提到最上，点了别的，窗口里有没保存的改动就先问“放弃没保存的修改？”，答“放弃”才换。“挑模型”按服务商 id 管，收起那家不关窗，管理着的那家被删了才关；它读这家在列表里与不在列表里的行，窗口关掉或再打开后迟到的结果丢掉；“完成”一次写加入与移出（`setModels`），缺上下文窗口的加入后停用。
- “重新拉取”调 `refreshSource`：受理即回，进度与结果随快照的 `source` 写在“更多”里；拉取失败的原因在模型区也写一份。没受理（没有可用的密钥、服务商不在了）的原因写在来源一行下。
- “测一下全部”在数据模块里逐个调 `check`、同时至多 4 个；中止句柄与结果都在数据模块里，离开页面不取消。要测的超过 20 个时先在按钮旁弹一个小浮层（`Popover`，不挡页面）写个数与“会按服务商的价格计费”，点“开始测”才开始，点外面、Esc 或再点按钮收起；确认的是那一份名单，测的也是它；展开别家时收起；浮层关上后焦点回到模型区头的按钮。没测成的原因写在模型列表头上。
- 接口格式的测试（输出 21）的状态在页面：测之前等还没回来的连接写入（改地址、格式、认证、密钥）写完；展开别家、离开页面时取消在途的，结果不跨服务商留。采纳（`adoptApi`）失败为 `connection-changed` 时不发通知（结果块随快照置灰），别的失败照常通知。
- “去掉”先确认（写明几个模型、密钥一起删、哪几档会变成没绑定）。去掉后焦点到下一家那一行，没有时上一家，都没有时“接上一家”的第一个选项；取消或失败时回到那家的“去掉”。都等确认框真正关掉、这家从快照里消失之后再移焦点。
- 写失败：经 `reportWriteFailure(没保存的那一项, {reason, uncertain})` 交给窗口通知，`unknown-outcome` 时 `uncertain` 为真；控件随后跟着快照回到实际值。
- 打开到指定位置（对话的提示卡用）：第一份快照到了才取走 `focus`（`takeFocus`）。`add` 打开“接上一家”；已有的服务商 id 展开这家并聚焦密钥框（存着密钥时先换成输入框；用 ChatGPT 登录的聚焦登录按钮；不要认证的与已登录的只展开）；认不出的取走后不动。

## 数据

```ts
defineProps<{
    store: ModelsStore;                                             // 浏览器入口建的数据模块，两段共用
    connect: ConnectPanelState;                                     // “接上一家”的状态，浏览器入口建的
    writable: boolean;                                              // 当前标签那一层能不能写（页面上下文的 writable）
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];  // 写失败交给窗口通知
    focus?: string | null;                                          // 页面上下文的 focus；缺省 null
    takeFocus?: () => string | null;                                // 取走 focus（页面上下文的 takeFocus）；缺省总是 null（Lab 与测试不给时不定位）
    openExternal?: (href: string) => "opened" | "blocked";          // 在浏览器里打开授权页；缺省总是 blocked（详情给链接）
}>();
```

没有 emits、slots 与 expose；attrs 落在根元素上。钩子：`data-provider-add`、`data-provider-all`，每家的在各子组件里。

## 状态

- 读取中：第一份快照之前写“读取中”。
- 只读：远程合同不可用（服务端入口没运行或已停止）时顶上写一句说明，写控件全部停用；层不能写（`writable` 为假）时同样停用。
- 空：没有服务商时只有“先接上一家模型”那张卡片。
- 出错：写失败走窗口通知；读模型行失败的原因写在模型列表头上。

## 不支持

- 本作品标签下编辑（两个设置项只允许用户层）。
- 兼容选项（见 Spec 的非目标）。

## 隐藏通道理由

- `state:local`：展开着的服务商、“接上一家”开着没有、各窗口的开合与它们的读取结果、测全部的确认浮层、正在确认去掉的那家、在途的登录与退出（授权地址、退出后的说明）。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：窗口、对话框、浮层、下拉与提示传送到 `body`。

数据模块、`connect`、`writable` 与 `reportWriteFailure` 都经属性传入，读写走的是这条明面通道，所以页面没有 `io:*` 与 `state:shared-*` 标签，能在 Lab 里用内存里的远程合同替身摆出来（场景见 `models/web/lab/ModelsPageFixture.vue`）。
