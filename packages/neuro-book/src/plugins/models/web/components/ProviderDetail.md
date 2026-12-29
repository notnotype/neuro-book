---
标签: [state:local, state:inject, env:portal]
---

# ProviderDetail

一家服务商的右侧详情工作区（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 4 到 8、20 到 23），放进 [`ProvidersPage`](ProvidersPage.md) 的右半区，收成两层并用 `SettingsGroup` 同款暖白分组卡（`--panel-surface`，圆角 `--radius-panel`）分区，零行间横线：

- **第 1 层（身份 + 连接）**：顶部粘性插槽 `identity`（[`ProviderHeader`](ProviderHeader.md)，无底线）与 [`ProviderConnection`](ProviderConnection.md) 配合（健康时头部直接展示接法与“连接设置”开关、名下零副行；缺凭据、登录异常、拉取失败或外部定位到密钥框时自动展开连接卡）。
- **第 2 层（模型工具条 + 暖白分组卡）**：1 排模型工具条落在窗口浅底上（15px “模型”标题与 `已启用/总数`、重新拉取图标钮、定宽行内搜索框、单枚筛选弹层 [`ModelsFilterPopover`](ModelsFilterPopover.md) 与同外观 `secondary` 的“挑模型”“手动加”“测全部”），下方是与“外观”“默认模型”同款的 `SettingsGroup` 暖白分组卡（外层不裁剪阴影，四边完整可见；去表头、零分割线、行高 38px；有激活筛选时已选芯片条落在列表卡顶部，不改变外框尺寸与位置）。
  - 超过 12 个且未搜索、未筛选时按 6 大粗品牌分组（安静无底色无底线标题，文字与下方模型行左缘严格对齐、折叠箭头挂在左侧外缘，吸顶取 `--panel-surface`）：200 个以内默认展开、可点击折叠；超过 200 个默认收起、收起的不渲染；搜索或筛选后平铺显示，至多画 200 行。在品牌组内（或按品牌筛选时）去掉与分组重复的厂商路径前缀后传给 [`ModelRow`](ModelRow.md) 展示短 id。针对硅基流动（`siliconflow` 模板或 `api.siliconflow.cn` 地址），排序时将非 `Pro/` 模型排在 `Pro/` 之前，并给 `Pro/` 模型传入计费轻提示（`billingHint`）。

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
    (e: "focus-header-summary"): void;
}>();
defineSlots<{identity?(props: {connectionOpen: boolean; canToggleConnection: boolean; toggleConnection: () => void}): unknown}>();
defineExpose<{focusKey(): Promise<void>; openAdvanced(): Promise<void>}>();
```

钩子：`data-provider-detail`、`data-models-ratio`、`data-models-refresh`、`data-models-search`、`data-models-filter`、`data-models-active-filters`、`data-models-manage`、`data-models-add`、`data-models-check-all`、`data-models-cancel`、`data-models-check-progress`、`data-models-check-announce`、`data-models-table`、`data-models-scroll`、`data-model-brand-group`、`data-models-more`、`data-check-error`、`data-rows-failure`；连接区钩子见 [`ProviderConnection`](ProviderConnection.md)。

## 隐藏通道理由

- `state:local`：搜索词、筛选条件、品牌组手动展开/折叠覆盖态与检测全部播报文案。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：筛选弹层、失败详情、下拉与提示传送到 `body`。
