---
标签: [state:local, state:inject, env:portal]
---

# ProviderDetail

一家服务商展开后的详情（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 4 到 8），放在 [`ProviderEntry`](ProviderEntry.md) 里，从上到下：

- 密钥、接口地址、有地区的模板的地区，左边名字右边控件，说明收进名字旁的提示。
- “模型”：行尾是“挑模型”“手动加一个”与“测一下全部”（测试进行中换成“不测了”，测全部时旁边写“测了 N / M”；进度不播报，开始与结束时由一个常驻的隐藏播报区各说一句）；下面是模型的网格（每格见 [`ModelRow`](ModelRow.md)），宽时两列，卡片不到 560px 时一列。拉取列表失败时原因写在这里（`data-source-problem`）。
- “更多”，平时收着：名字和图标（插槽 `identity`，页面放 [`ProviderHeader`](ProviderHeader.md)）、接口格式、认证方式、代理、请求头、模型名单的来源与“重新拉取”、“新出的模型自动加进来”（空白模板也有）。
- 最下面靠右是“去掉某某…”，发 `remove`，确认由页面做。

组件是受控的：改了什么就发对应的事件，写入与失败的通知由页面做。存着密钥时密钥一行写“存在这台电脑上”（`data-key-stored`）与“换一把”（`data-key-replace`），点了才换成输入框（旁边有“清除”），焦点离开这一行或回车交出后收回去；没有密钥与 `env:` 引用一直是输入框。密钥框与地址框在失焦或回车时才发，与当前值相同时不发；原文密钥发出后框里清空（密钥不留在浏览器里），`env:` 引用照原样显示，引用的变量没有值时框标红并写原因。改过模板的地址时出现“还原地址”，地址改回模板地址也算恢复；选回模板的协议发 `api: null`。改了地址或接口格式的后果（按通用协议发送）不在界面上解释，写在组件的注释里。不要认证（`auth: "none"`）的服务商不显示密钥框。写失败时快照不变，输入框看不出要回到实际值，所以由页面递增 `resetToken` 通知。别处改了密钥或地址时，正在编辑的框不被打断，失焦后再换成实际值；回车之后紧接着失焦不重复发。地址要以 http:// 或 https:// 开头、能解析，否则原位写原因、不发。

“更多”里的代理（[`network/egress.md`](../../../../../../../docs/specs/network/egress.md)）：下拉选跟着应用设置（缺省，不写）、跟随系统、自己填、不走代理，选了就写；选“自己填”时下面展开地址框、焦点进框，失焦或回车时写，地址填好之前不写（停在“自己填”）；不是 http 或 https、带用户名密码的原位写原因（`role="alert"`），不写进设置。

接口格式下拉左边是“测一下”（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 21），结果块 [`ApiDetectResults`](ApiDetectResults.md) 在下拉下面。只测已保存的配置：点按钮时先把地址框里的草稿交出去（发 `update`，页面等它写完再检测），草稿不合格时不检测、原位写原因、焦点回到地址框；按钮不因“没保存”停用。在结果块里填模型 id 再检测时，输入框随块换掉，焦点交给这个按钮。

| 情形 | 按钮 |
|---|---|
| 没有可用的密钥（要密钥的服务商） | 停用，下面写“先填密钥才能测”（`data-api-detect-needs-key`） |
| 只读 | 停用 |
| 检测进行中 | 同一个按钮换成“不测了”（只换文字与动作，不换元素，所以焦点留在原处；不停用），点了发 `cancel-detect` |
| 其余 | “测一下”，点了发 `detect` |

用 ChatGPT 登录的服务商（快照的 `key.kind` 为 `login`，[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 23）：密钥一行换成“ChatGPT 账号”一行（`data-login-state` 是状态），接口地址与地区不显示，“更多”里没有接口格式与“测一下”、认证方式、请求头。左边是名字与说明提示，右边是状态（`aria-live="polite"`）与一个按钮：

| 状态 | 状态行 | 按钮 |
|---|---|---|
| `signed-out` | 还没有登录 | “用 ChatGPT 登录”，点了发 `login` |
| `pending` | 在浏览器里完成登录后回到这里；页面交进来 `loginLink` 时下面给“浏览器没有打开？”的链接 | 同一个按钮换成“取消登录”（只换文字、图标与动作，焦点留在原处），点了发 `cancel-login` |
| `signed-in` | 已登录：账号 | “退出登录”，点了发 `logout` |
| `expired` | 登录已失效 | “重新登录”，点了发 `login` |

登录成功时按钮让位给“退出登录”，退出后反过来：焦点在其中一个上时交给换上来的那个，不落到页面上。页面交进来 `loginBusy` 时按钮与“退出登录”不再发事件（不停用，停用会让焦点掉），退出在途时状态行写“正在退出…”。上一次登录没成功的原因（`error`）、额度用完（`limited`，带“管理用量”链接）写在下面（`role="alert"`）；退出没能确认注销时页面交进来 `loginNotice`，写在最下面（`role="status"`）。没登录时来源一行写“先登录才能拉取”。

来源一行按快照的 `source` 写（[`models/service.md`](../../../../../../../docs/specs/models/service.md)“模型来源”），`aria-live="polite"`：

| 状态 | 文字 | “重新拉取” |
|---|---|---|
| `refreshing` | 正在拉取服务商的模型列表 | 可点（与在途的合并） |
| 有 `error`、有可用的旧列表 | 拉取失败：原因；沿用某时的列表（红字） | 可点 |
| 有 `error`、没有旧列表 | 拉取失败：原因（红字） | 可点 |
| `changed` | 地址、协议或凭据改过，重新拉取后更新 | 可点 |
| `ok` | 服务商的模型列表，更新于某时 | 可点 |
| `none` | 目录模板：用内置的模型目录；空白模板：还没有拉到服务商的模型列表 | 可点 |

没有可用的密钥（`none`、引用的变量没有值）时按钮停用，旁边写“先填密钥才能拉取”；只读时停用；拉取进行中不停用（再点与在途的合并，停用会让焦点掉到页面上）。点了发 `refresh-source`，结果随快照回来；没被受理的原因由页面经 `sourceError` 交进来，写在这一行下面（`role="alert"`）。时间按界面语言写。

模型行由页面读完交进来（`rows`，来自选用数据）。12 个以内直接平铺，不写系列、没有搜索框；更多时按系列分组、可折叠，上面有搜索框（名称与 id，组件里过滤）。不搜索时：模型不多于 30 个系列默认展开，更多时默认收起，收起的组不渲染，用户点过的组按相反的来；搜索时命中的组全部展开、组头停用，至多画 200 行，多出的写“还有 N 条，缩小搜索词”。读行失败时写原因与“重试”（发 `reload-rows`）。

文字选择：字段下的提示与检查失败的原文可选（见 nb-ui 开发规范的“文字能否选中”）。

## 数据

```ts
type ProviderProxy = {mode: "system"} | {mode: "direct"} | {mode: "custom"; url: string};
type ProviderPatch = {name?: string; region?: string | null; baseUrl?: string | null; api?: Api | null; auth?: "default" | "bearer" | "none"; headers?: Record<string, string>; followSource?: boolean; proxy?: ProviderProxy | null};
defineProps<{
    provider: SnapshotProvider;
    rows?: readonly ModelRow[];                             // 这家的模型行，缺省空
    rowsLoading?: boolean;                                  // 还在读，缺省 false
    rowsFailure?: string;                                   // 读行失败的原因，缺省空
    template?: Template | null;                             // 这家的模板（地区）；模板表还没读到时 null，缺省 null
    checks?: ReadonlyMap<string, CheckState>;               // 键 `<服务商>/<模型>`，缺省空
    roleUsage?: ReadonlyMap<string, readonly string[]>;     // 模型 id → 绑着它的角色名，缺省空
    disabled?: boolean;                                     // 只读，缺省 false
    resetToken?: number;                                    // 变了就把密钥、地址的草稿换回实际值、请求头编辑器重建（页面在写失败后加一），缺省 0
    checkError?: string;                                    // 这家最近一次“没检成”的原因，写在模型列表头上，缺省空
    sourceError?: string;                                   // “重新拉取”没被受理的原因，写在来源一行下，缺省空
    detect?: ApiDetectState;                                // 这家的协议检测，页面持有，缺省 {status: "idle"}
    checkRun?: CheckRun | null;                             // 进行中的“检测全部”的进度，缺省 null
    loginLink?: string;                                     // 登录型：浏览器没能打开授权页时的地址，缺省空
    loginNotice?: string;                                   // 登录型：退出没能确认注销时的说明，缺省空
    loginBusy?: "login" | "logout" | null;                  // 登录型：页面发出、还没回来的登录或退出，缺省 null
}>();
defineEmits<{
    (e: "set-key", value: string): void;                    // 原文或 `env:<变量名>`
    (e: "clear-key"): void;
    (e: "update", patch: ProviderPatch): void;              // `baseUrl: null` 是恢复模板地址，`api: null` 是回到模板的协议，`proxy: null` 是跟随应用
    (e: "toggle-model", id: string, enabled: boolean): void;
    (e: "check", id: string): void;
    (e: "check-all"): void;
    (e: "cancel-checks"): void;
    (e: "cancel-check", id: string): void;                  // 取消一个模型的检测
    (e: "edit-model", id: string): void;
    (e: "add-model"): void;
    (e: "manage"): void;
    (e: "reload-rows"): void;                               // 读行失败后点“重试”
    (e: "refresh-source"): void;                            // 重新拉取这家的模型列表
    (e: "detect", model?: string): void;                    // 检测协议；`model` 是没有可用模型时用户在结果块里填的
    (e: "cancel-detect"): void;
    (e: "adopt", api: Api, connection: string): void;       // 结果块里点“用这个”，带那一行的连接版本
    (e: "remove"): void;                                    // 去掉这家，确认由页面做
    (e: "login"): void;                                     // 登录型：开始登录或重新登录
    (e: "cancel-login"): void;                              // 登录型：取消进行中的登录
    (e: "logout"): void;                                    // 登录型：退出登录
}>();
defineSlots<{identity?(): unknown}>();                      // “更多”里的第一行
defineExpose<{focusKey(): Promise<void>}>();                // 聚焦密钥框；存着密钥时先换成输入框；登录型的聚焦登录（或取消）按钮；不要密钥的与已登录的什么都不做
```

钩子：`data-region-select`、`data-api-select`、`data-api-detect-start`、`data-api-detect-cancel`、`data-api-detect-needs-key`、`data-models-check-progress`、`data-models-check-announce`、`data-source-status`、`data-source-refresh`、`data-source-needs-key`、`data-source-error`、`data-follow-source`、`data-models-search`、`data-models-more`、`data-rows-failure`、`data-models-add`、`data-models-manage`、`data-provider-advanced`、`data-provider-remove`；登录型另有 `data-login-state`、`data-login-status`、`data-login-start`、`data-login-cancel`、`data-login-logout`、`data-login-link`、`data-login-error`、`data-login-limited`、`data-login-usage`、`data-login-notice`。

attrs 落在根元素上。

## 隐藏通道理由

- `state:local`：密钥与地址的输入草稿（失焦才交）、是不是在换密钥、搜索词、系列与“更多”的折叠。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：下拉、提示与失败详情的浮层传送到 `body`。
