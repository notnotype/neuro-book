---
标签: [state:local, state:inject, env:portal]
---

# ProviderDetail

一家服务商的右侧详情工作区（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 4 到 8、20 到 23），放进 [`ProvidersPage`](ProvidersPage.md) 的右半区，从上到下：

- 顶部插槽 `identity`：粘性服务商头部（[`ProviderHeader`](ProviderHeader.md)，固定在顶上不随列表滚走）。
- 连接区（[`ProviderConnection`](ProviderConnection.md)）：健康时默认收成 1 行摘要条，缺凭据、登录异常、拉取失败或从别处定位到密钥框时自动展开。
- 1 排模型工具条：“模型”与 `已启用/总数`、重新拉取图标钮、行内搜索框（超过 8 个模型显示，按 Esc 有词时只清空不关窗口）、单枚筛选弹层（[`ModelsFilterPopover`](ModelsFilterPopover.md)，含粗品牌、状态与能力多选及带说明的自动加入新模型开关）与同外观（`secondary`）的“挑模型”“手动加”“测全部”（进行中写进度 `测了 N / M` 并换成“不测了”，由常驻隐藏播报区在开始/结束各播一句）。有激活筛选时下方多出可移除的已选芯片条；平时不占高度。
- 独立滚动的模型表：26px 轻量列头与 36px 单行 [`ModelRow`](ModelRow.md)（登录型服务商传入 `includedInPlan` 与 `isLogin`）共用 `--model-cols` 轨道（窄容器同步隐藏单价、能力/窗口列）。12 个以内平铺；超过 12 个且未搜索、未启用任何筛选条件时按 6 大粗品牌（Claude / GPT / Gemini / DeepSeek / Qwen / 其他）分组：200 个以内默认展开、可点击品牌头折叠；超过 200 个默认收起、收起的不渲染；搜索或启用任一筛选后平铺显示，至多画 200 行，多出的写“还有 N 条，缩小搜索词”。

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
}>();
defineSlots<{identity?(): unknown}>();
defineExpose<{focusKey(): Promise<void>; openAdvanced(): Promise<void>}>();
```

钩子：`data-provider-detail`、`data-models-ratio`、`data-models-refresh`、`data-models-search`、`data-models-filter`、`data-models-active-filters`、`data-models-manage`、`data-models-add`、`data-models-check-all`、`data-models-cancel`、`data-models-check-progress`、`data-models-check-announce`、`data-models-table`、`data-models-scroll`、`data-model-brand-group`、`data-models-more`、`data-check-error`、`data-rows-failure`；连接区钩子见 [`ProviderConnection`](ProviderConnection.md)。

## 隐藏通道理由

- `state:local`：搜索词、筛选条件、品牌组手动展开/折叠覆盖态与检测全部播报文案。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：筛选弹层、失败详情、下拉与提示传送到 `body`。
