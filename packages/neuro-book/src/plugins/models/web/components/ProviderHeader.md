---
标签: [state:local, state:inject, env:portal]
别名: ["服务商头部", "服务商的名字和图标", "Provider Header"]
---

# ProviderHeader

服务商详情顶部的粘性头部（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 4、12、19）：左边是可点击图标、行内可改名称与诚实状态点加文字；右边在 `showMore` 开启时仅留一枚 `⋯` 更多菜单（重命名、更换图标、复制一份、认证/代理与请求头、删除这家服务商…），头部不常驻删除按钮。

## 布局与交互

- **图标**：点图标按钮或菜单里的“更换图标”开一个三页签固定高度面板（无底槽、选中浮起独立纸片的 `role="tablist"`，切换页签不改变浮层宽高与位置）。“内置”：搜索框加网格，只列模板用到的、图标表里有的；“上传”：一个按钮打开藏起来的文件框（键盘只停一处），选一张图片，在客户端缩成边长 128 像素以内的 PNG 再发 `set-icon`（不收 SVG；不是图片、读取失败、缩后仍过大各有原因）；“首字母”：一个按钮。服务商已有自己的图标时底部多一个“恢复模板的图标”。面板里一行 `role="alert"` 写失败原因（客户端的，或父组件交回的 `iconError`）；写入中（`iconBusy`）与上传中面板的控件停用。
- **名称**：状态紧跟在服务商名称后（不给隐藏铅笔留空位），改名铅笔位于状态之后，桌面端平时隐退、悬停或聚焦头部左区时显现且绝不推动状态位置；点名称、铅笔或菜单里的“重命名”变成输入框，回车或失焦提交（输入法组字时的回车不算），Esc 仅取消本次编辑并阻止冒泡（不关设置窗口），焦点还给铅笔；空名或没改回退不报错；与别家重名在输入框下写“已有同名服务商”并停在编辑状态，不发事件。
- **诚实状态与接法**：传入 `status` 时用 7px 状态圆点与 `--text-xs` 次要/语义文字展示（无自定义胶囊底）；传入 `accessLabel` / `accessIcon` 时在状态后安静标明接入方式（API 密钥 / 环境变量 / ChatGPT 账号 / 免密钥），文字落在独立截断层（`.provider-header__access-text`）绝不半字裁切；容器不宽于 480px 时状态与接法自动折到名称正下方对齐，确保长名称与窄窗下名称和接法完整可读。
- **连接开关与更多菜单**：传入 `connectionAction` 时在 `⋯` 左侧放一枚安静的“连接设置”（`data-conn-summary`）/“收起连接”（`data-conn-collapse`）开关（故障态不可收起时隐藏）；`showMore` 为真时用 nb-ui `DropdownMenu` 收纳重命名、更换图标、复制一份、认证/代理与请求头与删除这家服务商…；为假时（独立预览）显示“复制一份”按钮。

## 数据

```ts
defineProps<{
    provider: SnapshotProvider;
    takenNames?: ReadonlySet<string>;     // 别家的名称（小写），缺省空
    builtinKeys?: readonly string[];      // 内置图标可选的键，缺省空
    status?: ProviderStatusInfo | null;   // 诚实状态，缺省 null
    accessLabel?: string;                 // 接法简标，缺省空
    accessIcon?: string;                  // 接法图标类名，缺省空
    connectionAction?: {open: boolean; canCollapse: boolean} | null;
    showMore?: boolean;                   // 是否显示右侧 ⋯ 菜单，缺省 false
    disabled?: boolean;                   // 只读时停用，缺省 false
    iconBusy?: boolean;
    iconError?: string;
    duplicating?: boolean;
    codec?: IconCodec;                    // 缩图的解码与编码；缺省是浏览器画布，测试给假的
}>();
defineEmits<{
    (e: "rename", name: string): void;
    (e: "set-icon", icon: {kind: "upload"; png: string} | {kind: "builtin"; key: string} | {kind: "initial"} | null): void;
    (e: "duplicate"): void;
    (e: "open-advanced"): void;
    (e: "toggle-connection"): void;
    (e: "remove"): void;
}>();
defineExpose<{startRename(): Promise<void>; openIconPicker(): void; focusMore(): void; focusConnectionSummary(): void}>();
```

钩子：`data-provider-header`、`data-provider-icon-button`、`data-provider-icon-panel`、`data-icon-choice`、`data-icon-file`、`data-icon-initial`、`data-icon-restore`、`data-icon-error`、`data-provider-name`、`data-provider-rename`、`data-provider-name-input`、`data-name-problem`、`data-provider-status`、`data-provider-access`、`data-conn-summary`、`data-conn-collapse`、`data-provider-more`、`data-provider-duplicate`。

## 隐藏通道理由

- `state:local`：名称是否在编辑与草稿、面板的页签与搜索词、上传中、客户端的失败原因。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：图标面板、下拉菜单与提示传送到 `body`。
