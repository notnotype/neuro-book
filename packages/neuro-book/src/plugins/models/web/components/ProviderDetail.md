---
标签: [state:local, state:inject, env:portal]
---

# ProviderDetail

一家服务商的右侧详情工作区（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 4 到 8、20 到 23），放进 [`ProvidersPage`](ProvidersPage.md) 的右半区，收成两层并用 `SettingsGroup` 同款暖白分组卡（`--panel-surface`，圆角 `--radius-panel`）分区，零行间横线：

- **第 1 层（身份 + 连接）**：顶部粘性插槽 `identity`（[`ProviderHeader`](ProviderHeader.md)，无底线）紧贴 [`ProviderConnection`](ProviderConnection.md) 的 1 行无边摘要副标题；缺凭据、登录异常、拉取失败或外部定位到密钥框时展开连接区。
- **第 2 层（模型工具条 + 列表卡）**：1 排模型工具条（“模型”与 `已启用/总数`、重新拉取图标钮、定宽行内搜索框、单枚筛选弹层 [`ModelsFilterPopover`](ModelsFilterPopover.md) 与同外观 `secondary` 的“挑模型”“手动加”“测全部”），下方是独立滚动、去表头零行线的模型列表（有激活筛选时已选芯片条落在列表卡顶部，不改变外框尺寸与位置）：
  - 画法甲（`layout="a"`，偏稿子紧凑单卡）：整块右侧共在一张暖白卡内，仅工具条下方留 1 条细线，行高 34px。
  - 画法乙（`layout="b"`，偏现有设置页分组卡）：身份头、连接副标题与工具条落在窗口浅底上（展开的连接区与模型列表各自为独立暖白分组卡），零分割线，行高 38px。
  - 超过 12 个且未搜索、未筛选时按 6 大粗品牌分组（安静无底色无底线标题，吸顶取 `--panel-surface`）：200 个以内默认展开、可点击折叠；超过 200 个默认收起、收起的不渲染；搜索或筛选后平铺显示，至多画 200 行。

## 数据

```ts
defineProps<{
    provider: SnapshotProvider;
    rows?: readonly ModelRow[];
    rowsLoading?: boolean;
    rowsFailure?: string;
    template?: Template | null;
    checks?: ReadonlyMap<string, CheckState>;
    roleUsage?: ReadonlyMap<string, readonly string[]>;
    disabled?: boolean;
    layout?: "a" | "b";
    resetToken?: number;
    checkError?: string;
    sourceError?: string;
    detect?: ApiDetectState;
    checkRun?: CheckRun | null;
    loginLink?: string;
    loginNotice?: string;
    loginBusy?: "login" | "logout" | null;
}>();
defineEmits<{
    (e: "set-key", value: string): void;
    (e: "clear-key"): void;
    (e: "update", patch: ProviderPatch): void;
    (e: "toggle-model", id: string, enabled: boolean): void;
    (e: "check", id: string): void;
    (e: "check-all"): void;
    (e: "cancel-checks"): void;
    (e: "cancel-check", id: string): void;
    (e: "edit-model", id: string): void;
    (e: "add-model"): void;
    (e: "manage"): void;
    (e: "reload-rows"): void;
    (e: "refresh-source"): void;
    (e: "detect", model?: string): void;
    (e: "cancel-detect"): void;
    (e: "adopt", api: Api, connection: string): void;
    (e: "remove"): void;
    (e: "login"): void;
    (e: "cancel-login"): void;
    (e: "logout"): void;
}>();
defineSlots<{identity?(): unknown}>();
defineExpose<{focusKey(): Promise<void>; openAdvanced(): Promise<void>}>();
```

钩子：`data-provider-detail`、`data-models-ratio`、`data-models-refresh`、`data-models-search`、`data-models-filter`、`data-models-active-filters`、`data-models-manage`、`data-models-add`、`data-models-check-all`、`data-models-cancel`、`data-models-check-progress`、`data-models-check-announce`、`data-models-table`、`data-models-scroll`、`data-model-brand-group`、`data-models-more`、`data-check-error`、`data-rows-failure`；连接区钩子见 [`ProviderConnection`](ProviderConnection.md)。

## 隐藏通道理由

- `state:local`：搜索词、筛选条件、品牌组手动展开/折叠覆盖态与检测全部播报文案。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：筛选弹层、失败详情、下拉与提示传送到 `body`。
