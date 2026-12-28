<script setup lang="ts">
import {referenceOf, rolesUsing} from "@notnotype/nb-models/config";
import type {ModelConfig} from "@notnotype/nb-models/config";
import type {ModelRow, SnapshotProvider, Template} from "@notnotype/nb-models/contract";
import {AlertDialog, Button, Popover} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {PROVIDER_ICON_FILES} from "nbook/ui/provider-icons";

import type {ConnectPanelState} from "../connect/panel-state";
import {CHECK_CONCURRENCY, CHECK_CONFIRM_ABOVE, detailText} from "../models-store";
import type {ModelsFailure, ModelsRemote, ModelsStore} from "../models-store";
import {providerStatusOf} from "../provider-status";
import {failureDetail, failureReason, roleName, useModelsText} from "../text";
import AllModelsView from "./AllModelsView.vue";
import type {ApiDetectState} from "./ApiDetectResults.vue";
import ConnectPanel from "./connect/ConnectPanel.vue";
import ManageModelsDialog from "./ManageModelsDialog.vue";
import type {ModelCandidate} from "./ManageModelsDialog.vue";
import ModelEditDialog from "./ModelEditDialog.vue";
import ProviderDetail from "./ProviderDetail.vue";
import ProviderHeader from "./ProviderHeader.vue";
import ProviderRail from "./ProviderRail.vue";

/**
 * “服务商与模型”页的“服务商”分段（同名 .md，docs/specs/models/settings-pages.md 输出 1 到 12、15 到 23）：
 * 0 家时居中展开“接一家”引导；有服务商时左安静侧栏（窄容器自动收成顶部下拉）+ 右选中详情 / 全部模型 / 接一家。
 * 所有读写经共享数据模块，写失败经 `reportWriteFailure` 交给窗口通知。
 */
type ProviderPatch = Parameters<ModelsRemote["updateProvider"]>[0]["patch"];

const props = withDefaults(defineProps<{
    store: ModelsStore;
    /** “接一家”的状态：设置页自己的一份，与对话旁的面板分开，关掉窗口再打开时填到一半的还在。 */
    connect: ConnectPanelState;
    /** 当前标签那一层能不能写（页面上下文的 `writable`）。 */
    writable: boolean;
    /** 写失败交给窗口通知（页面上下文的 `reportWriteFailure`）。 */
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 打开设置时要定位到的东西（页面上下文的 `focus`，settings-pages.md 输出 18）；数据到了再经 `takeFocus` 取走。 */
    focus?: string | null;
    /** 取走 `focus` 并清空（页面上下文的 `takeFocus`）。写成函数类型，避免开发模式下运行时校验报类型不符。 */
    takeFocus?: () => string | null;
    /** 在系统浏览器里打开授权页，交回是否被拦下；不给时一律当作被拦下并显示链接。 */
    openExternal?: (href: string) => "opened" | "blocked";
}>(), {focus: null, takeFocus: () => null, openExternal: () => "blocked" as const});

const text = useModelsText();
const port = useText();
const snapshot = props.store.snapshot;
const providers = computed(() => snapshot.value?.providers ?? []);
const roles = computed(() => snapshot.value?.roles ?? []);
const disabled = computed(() => !props.store.available.value || !props.writable);

onMounted(() => {
    void props.store.start();
    void props.store.loadTemplates();
});

// ---- 选中哪一家（服务商 id 或 `"all"`） ----
const ALL = "all";
const selected = ref<string>("");
const current = computed(() => providers.value.find((provider) => provider.id === selected.value) ?? null);
const currentStatus = computed(() => (current.value === null ? null : providerStatusOf(current.value, props.store.checks, text)));

// 第一次拿到快照时选中第一家；选中的那家被删（别处删的也算）时落到第一家（都删完时清空）。
watch(snapshot, (now, before) => {
    if (now === null) return;
    if (before === null || before === undefined) {
        if (selected.value === "") selected.value = now.providers[0]?.id ?? "";
        return;
    }
    if (selected.value !== ALL && !now.providers.some((provider) => provider.id === selected.value)) {
        selected.value = now.providers[0]?.id ?? "";
    }
}, {immediate: true});

const page = ref<HTMLElement | null>(null);
const rail = ref<InstanceType<typeof ProviderRail> | null>(null);
const detailRef = ref<InstanceType<typeof ProviderDetail> | null>(null);
const headerRef = ref<InstanceType<typeof ProviderHeader> | null>(null);

function selectTarget(id: string): void {
    connecting.value = false;
    selected.value = id;
}

/** 这家每个模型被哪些角色用着（角色名）。 */
function roleUsage(provider: SnapshotProvider): Map<string, string[]> {
    const usage = new Map<string, string[]>();
    for (const role of rolesUsing(roles.value, provider.id)) {
        const model = role.model!.slice(provider.id.length + 1);
        usage.set(model, [...(usage.get(model) ?? []), roleName(text, role)]);
    }
    return usage;
}

// ---- 当前这家的模型行 ----
watch(() => current.value?.modelsRevision, () => {
    if (current.value !== null) void props.store.loadRows(current.value.id);
}, {immediate: true});
watch(current, (provider) => {
    if (provider !== null) void props.store.loadRows(provider.id);
});

const allRows = computed(() => {
    const states = providers.value.map((provider) => [provider.id, props.store.rowsOf(provider.id)] as const);
    return {
        rows: Object.fromEntries(states.map(([id, state]) => [id, state.rows])),
        loading: new Set(states.filter(([, state]) => state.loading).map(([id]) => id)),
        failures: Object.fromEntries(states.flatMap(([id, state]) => (state.failure === null ? [] : [[id, failureReason(port, state.failure)]]))),
    };
});
function rowsFailureOf(provider: SnapshotProvider): string {
    const {failure} = props.store.rowsOf(provider.id);
    return failure === null ? "" : failureReason(port, failure);
}
const templates = props.store.templates;
const templateOf = (provider: SnapshotProvider): Template | null => templates.value?.find((template) => template.id === provider.template) ?? null;
const builtinKeys = computed(() => [...new Set((templates.value ?? []).flatMap((template) => (template.logo !== null && template.logo in PROVIDER_ICON_FILES ? [template.logo] : [])))].sort());
const takenNamesBut = (id: string): Set<string> => new Set(providers.value.filter((provider) => provider.id !== id).map((provider) => provider.name.trim().toLowerCase()));

// ---- 名字、图标、复制与右键菜单快捷入口 ----
const iconBusy = ref(false);
const iconError = ref("");
const duplicating = ref(false);
watch(selected, () => {
    iconError.value = "";
});

async function renameProvider(provider: SnapshotProvider, name: string): Promise<void> {
    await updateProvider(provider, {name});
}
async function setIcon(provider: SnapshotProvider, icon: Parameters<ModelsRemote["setIcon"]>[0]["icon"]): Promise<void> {
    iconBusy.value = true;
    iconError.value = "";
    const result = await props.store.call("setIcon", {provider: provider.id, icon});
    iconBusy.value = false;
    if (!result.ok) iconError.value = result.failure.code === "icon-rejected" ? text("header.icon.errors.rejected", {detail: detailText(result.failure.detail)}) : failureReason(port, result.failure);
}
async function duplicateProvider(provider: SnapshotProvider): Promise<void> {
    duplicating.value = true;
    const result = await props.store.call("duplicateProvider", {id: provider.id});
    duplicating.value = false;
    if (!result.ok) {
        if (result.failure.code === "partially-applied") {
            const id = (result.failure.detail as {id?: string}).id;
            if (id !== undefined) {
                connecting.value = false;
                selected.value = id;
            }
            const copy = providers.value.find((item) => item.id === id)?.name ?? provider.name;
            props.reportWriteFailure(subjectOf(provider), {reason: text("header.keyNotCopied", {name: copy}), uncertain: false});
            return;
        }
        report(subjectOf(provider), result.failure);
        return;
    }
    await openProvider(result.value.id);
}

/** 选中一家并把焦点放到侧栏里它那一项：写入返回可能早于快照，先等这家出现。 */
async function openProvider(id: string): Promise<void> {
    connecting.value = false;
    selected.value = id;
    await untilProviders((list) => list.some((provider) => provider.id === id));
    selected.value = id;
    await nextTick();
    rail.value?.focusItem(id);
}

function untilProviders(ready: (list: readonly SnapshotProvider[]) => boolean): Promise<void> {
    if (ready(providers.value)) return Promise.resolve();
    return new Promise<void>((resolve) => {
        const stop = watch(providers, (list) => {
            if (!ready(list)) return;
            stop();
            resolve();
        });
    });
}

async function onRailRename(id: string): Promise<void> {
    selectTarget(id);
    await nextTick();
    await headerRef.value?.startRename();
}

async function onRailChangeIcon(id: string): Promise<void> {
    selectTarget(id);
    await nextTick();
    headerRef.value?.openIconPicker();
}

function onRailDuplicate(id: string): void {
    const provider = providers.value.find((item) => item.id === id);
    if (provider !== undefined) void duplicateProvider(provider);
}

async function onRailOpenAdvanced(id: string): Promise<void> {
    selectTarget(id);
    await nextTick();
    await detailRef.value?.openAdvanced();
}

// ---- 写入 ----
const resetToken = ref(0);
function report(subject: string, failure: ModelsFailure): void {
    props.reportWriteFailure(subject, {reason: failureReason(port, failure), ...failureDetail(failure), uncertain: failure.code === "unknown-outcome"});
    resetToken.value += 1;
}
const subjectOf = (provider: SnapshotProvider): string => text("subject.provider", {name: provider.name});

const sourceErrors = ref(new Map<string, string>());
async function refreshSource(provider: SnapshotProvider): Promise<void> {
    const result = await props.store.call("refreshSource", {provider: provider.id});
    const next = new Map(sourceErrors.value);
    if (result.ok) next.delete(provider.id);
    else next.set(provider.id, failureReason(port, result.failure));
    sourceErrors.value = next;
}

const pendingWrites = new Set<Promise<unknown>>();
function tracked<T>(work: Promise<T>): Promise<T> {
    pendingWrites.add(work);
    void work.finally(() => pendingWrites.delete(work));
    return work;
}

async function setKey(provider: SnapshotProvider, value: string): Promise<void> {
    const result = await tracked(props.store.call("setKey", {provider: provider.id, value}));
    if (!result.ok) report(text("subject.key", {provider: provider.name}), result.failure);
}

async function clearKey(provider: SnapshotProvider): Promise<void> {
    const result = await tracked(props.store.call("clearKey", {provider: provider.id}));
    if (!result.ok) report(text("subject.key", {provider: provider.name}), result.failure);
}

// ---- 用 ChatGPT 登录（输出 23）----
const loginLinks = ref(new Map<string, string>());
const loginNotices = ref(new Map<string, string>());
const loginBusy = ref(new Map<string, "login" | "logout">());
function setEntry<Value>(map: {value: Map<string, Value>}, id: string, value: Value | null): void {
    const next = new Map(map.value);
    if (value === null) next.delete(id);
    else next.set(id, value);
    map.value = next;
}
watch(providers, (list) => {
    for (const id of loginLinks.value.keys()) {
        const key = list.find((item) => item.id === id)?.key;
        if (key?.kind !== "login" || key.state !== "pending") setEntry(loginLinks, id, null);
    }
    for (const id of loginNotices.value.keys()) {
        const key = list.find((item) => item.id === id)?.key;
        if (key?.kind !== "login" || key.state === "pending" || key.state === "signed-in") setEntry(loginNotices, id, null);
    }
});
async function startLogin(provider: SnapshotProvider): Promise<void> {
    if (loginBusy.value.has(provider.id)) return;
    setEntry(loginNotices, provider.id, null);
    setEntry(loginBusy, provider.id, "login");
    const result = await props.store.call("login", {provider: provider.id}).finally(() => setEntry(loginBusy, provider.id, null));
    if (!result.ok) {
        report(text("subject.login", {provider: provider.name}), result.failure);
        return;
    }
    setEntry(loginLinks, provider.id, props.openExternal(result.value.url) === "blocked" ? result.value.url : null);
}
async function cancelLogin(provider: SnapshotProvider): Promise<void> {
    setEntry(loginLinks, provider.id, null);
    const result = await props.store.call("cancelLogin", {provider: provider.id});
    if (!result.ok) report(text("subject.login", {provider: provider.name}), result.failure);
}
async function logout(provider: SnapshotProvider): Promise<void> {
    if (loginBusy.value.has(provider.id)) return;
    setEntry(loginBusy, provider.id, "logout");
    const result = await props.store.call("logout", {provider: provider.id}).finally(() => setEntry(loginBusy, provider.id, null));
    if (!result.ok) {
        report(text("subject.login", {provider: provider.name}), result.failure);
        return;
    }
    setEntry(loginNotices, provider.id, result.value.revoked ? null : text("connection.login.notRevoked"));
}

async function updateProvider(provider: SnapshotProvider, patch: ProviderPatch): Promise<void> {
    const result = await tracked(props.store.call("updateProvider", {id: provider.id, patch}));
    if (!result.ok) report(subjectOf(provider), result.failure);
}

// ---- 协议检测（输出 21）----
const detection = ref<{provider: string; state: ApiDetectState} | null>(null);
let detectController: AbortController | null = null;
const IDLE: ApiDetectState = {status: "idle"};
const detectState = (provider: SnapshotProvider): ApiDetectState => (detection.value?.provider === provider.id ? detection.value.state : IDLE);
function stopDetect(): void {
    detectController?.abort();
    detectController = null;
    detection.value = null;
}
async function detectApi(provider: SnapshotProvider, model?: string): Promise<void> {
    detectController?.abort();
    const controller = new AbortController();
    detectController = controller;
    detection.value = {provider: provider.id, state: {status: "running"}};
    await Promise.allSettled([...pendingWrites]);
    if (controller.signal.aborted) return;
    const result = await props.store.call("detectApi", {provider: provider.id, ...(model === undefined ? {} : {model})}, {signal: controller.signal});
    if (controller.signal.aborted) return;
    detectController = null;
    detection.value = {provider: provider.id, state: result.ok ? {status: "done", detection: result.value} : {status: "failed", code: result.failure.code, reason: failureReason(port, result.failure)}};
}
async function adoptApi(provider: SnapshotProvider, api: NonNullable<ProviderPatch["api"]>, connection: string): Promise<void> {
    const result = await tracked(props.store.call("adoptApi", {provider: provider.id, api, connection}));
    if (!result.ok && result.failure.code !== "connection-changed") report(subjectOf(provider), result.failure);
}
watch(selected, stopDetect);
onBeforeUnmount(stopDetect);

// ---- 检测全部 ----
const checkConfirm = ref<{provider: string; name: string; models: readonly string[]} | null>(null);
const checkShown = ref<{provider: string; name: string; models: readonly string[]} | null>(null);
watch(checkConfirm, (value) => {
    if (value !== null) checkShown.value = value;
});
const checkAnchor = ref<HTMLElement | null>(null);
async function checkAll(provider: SnapshotProvider): Promise<void> {
    if (checkConfirm.value !== null) {
        checkConfirm.value = null;
        return;
    }
    const models = await props.store.checkTargets(provider.id);
    if (models.length <= CHECK_CONFIRM_ABOVE) {
        void props.store.checkAll(provider.id, models);
        return;
    }
    checkAnchor.value = page.value?.querySelector<HTMLElement>("[data-models-check-all]") ?? null;
    if (checkAnchor.value === null) return;
    checkConfirm.value = {provider: provider.id, name: provider.name, models};
}
function confirmCheckAll(): void {
    const target = checkConfirm.value;
    checkConfirm.value = null;
    if (target === null) return;
    void props.store.checkAll(target.provider, target.models);
    void focusCheckButton();
}
async function focusCheckButton(): Promise<void> {
    await nextTick();
    page.value?.querySelector<HTMLElement>("[data-models-cancel], [data-models-check-all]")?.focus();
}
watch(selected, () => {
    checkConfirm.value = null;
});

function configOf(model: ModelRow, enabled: boolean): ModelConfig {
    return {
        id: model.id,
        enabled,
        origin: model.origin,
        name: model.name,
        group: model.group,
        ...(model.contextWindow === null ? {} : {contextWindow: model.contextWindow}),
        ...(model.maxOutput === null ? {} : {maxOutput: model.maxOutput}),
        vision: model.vision,
        reasoning: model.reasoning,
        efforts: [...model.efforts],
        ...(model.compaction === null ? {} : {compaction: model.compaction}),
        price: model.price,
        headers: {...model.headers},
    };
}

async function toggleModel(provider: SnapshotProvider, id: string, enabled: boolean): Promise<void> {
    const model = props.store.rowsOf(provider.id).rows.find((item) => item.id === id);
    if (model === undefined) return;
    const result = await props.store.call("upsertModel", {provider: provider.id, model: configOf(model, enabled)});
    if (!result.ok) report(text("subject.model", {name: model.name}), result.failure);
}

function checkError(provider: SnapshotProvider): string {
    const failure = props.store.checkErrors.get(provider.id);
    return failure === undefined ? "" : text("check.notRun", {reason: failureReason(port, failure)});
}

// ---- 接一家（第 1 批接现有 ConnectPanel 流程）----
const connecting = ref(false);
const connectView = computed(() => props.connect.view.value);
const mainBound = computed(() => (roles.value.find((role) => role.id === "main")?.model ?? null) !== null);
watch([snapshot, () => providers.value.length], ([now, count], prev) => {
    if (now === null) return;
    if (count === 0) {
        connecting.value = true;
    } else if (prev !== undefined && prev[1] === 0 && connecting.value && connectView.value.page === "pick") {
        // 另一个窗口刚接上了第一家：停在空态首屏的窗口立刻切到新服务商详情，不再滞留在引导面板里。
        connecting.value = false;
    }
}, {immediate: true});

const onModelPage = computed(() => connectView.value.page === "pick-model" || connectView.value.page === "all-models");
watch([connecting, onModelPage, mainBound], ([open, picked, bound]) => {
    if (!open || !picked || !bound) return;
    const provider = connectView.value.connected?.provider;
    connecting.value = false;
    props.connect.reset();
    if (provider !== undefined) void openProvider(provider);
});

async function openConnect(): Promise<void> {
    if (onModelPage.value && mainBound.value) props.connect.reset();
    connecting.value = true;
    await props.connect.load();
    await nextTick();
    page.value?.querySelector<HTMLElement>("[data-connect-page] input, [data-connect-provider], [data-connect-model]")?.focus();
}

const chatgpt = computed(() => (templates.value?.some((template) => template.id === "chatgpt" && template.addable) === true ? {added: providers.value.some((provider) => provider.key.kind === "login")} : null));
const addingChatgpt = ref(false);
async function signInChatgpt(): Promise<void> {
    if (addingChatgpt.value) return;
    let id = providers.value.find((provider) => provider.key.kind === "login")?.id;
    if (id === undefined) {
        addingChatgpt.value = true;
        const result = await props.store.call("addProvider", {template: "chatgpt"}).finally(() => {
            addingChatgpt.value = false;
        });
        if (!result.ok) {
            report(text("subject.provider", {name: "ChatGPT"}), result.failure);
            return;
        }
        id = result.value.id;
        const added = id;
        await untilProviders((list) => list.some((provider) => provider.id === added));
    }
    connecting.value = false;
    props.connect.reset();
    selected.value = id;
    await nextTick();
    await detailRef.value?.focusKey();
}

async function leaveConnect(): Promise<void> {
    connecting.value = false;
    if (selected.value === "" && providers.value.length > 0) selected.value = providers.value[0]!.id;
    await nextTick();
    rail.value?.focusAdd();
}

// ---- 编辑与手动添加 ----
const editTarget = ref<{readonly provider: string; readonly model: string | null} | null>(null);
const editProvider = computed(() => providers.value.find((provider) => provider.id === editTarget.value?.provider) ?? null);
const editModel = computed(() => (editProvider.value === null ? null : props.store.rowsOf(editProvider.value.id).rows.find((model) => model.id === editTarget.value?.model) ?? null));
const editRows = computed(() => (editProvider.value === null ? [] : props.store.rowsOf(editProvider.value.id).rows));
const editBusy = ref(false);
const editError = ref("");

watch([editProvider, editModel], ([provider, model]) => {
    if (editTarget.value === null) return;
    if (provider === null || (editTarget.value.model !== null && model === null)) editTarget.value = null;
});

const editWindow = ref<InstanceType<typeof ModelEditDialog> | null>(null);
async function openEdit(provider: string, model: string | null): Promise<void> {
    const open = editTarget.value;
    if (open !== null) {
        editWindow.value?.raise();
        if (open.provider === provider && open.model === model) return;
        if (!(await (editWindow.value?.confirmDiscard() ?? Promise.resolve(true)))) return;
    }
    editError.value = "";
    pendingFocus.value = null;
    editTarget.value = {provider, model};
    void props.store.loadRows(provider);
}

async function saveModel(model: ModelConfig): Promise<void> {
    const provider = editProvider.value;
    if (provider === null) return;
    editBusy.value = true;
    const result = await props.store.call("upsertModel", {provider: provider.id, model});
    editBusy.value = false;
    if (!result.ok) {
        editError.value = failureReason(port, result.failure);
        return;
    }
    pendingFocus.value = {provider: provider.id, model: model.id, revision: provider.modelsRevision};
    editTarget.value = null;
}

const pendingFocus = ref<{readonly provider: string; readonly model: string; readonly revision: string} | null>(null);
const focusRowState = computed<"none" | "waiting" | "ready" | "gone">(() => {
    const target = pendingFocus.value;
    if (target === null) return "none";
    const provider = providers.value.find((item) => item.id === target.provider);
    if (provider === undefined) return "gone";
    const state = props.store.rowsOf(target.provider);
    const row = state.rows.find((item) => item.id === target.model);
    if (row === undefined) return state.loading || state.revision === null ? "waiting" : "gone";
    if (row.status !== "incomplete") return "ready";
    return !state.loading && provider.modelsRevision !== target.revision && state.revision === provider.modelsRevision ? "gone" : "waiting";
});
watch(focusRowState, (state) => {
    const target = pendingFocus.value;
    if (state === "none" || state === "waiting" || target === null) return;
    pendingFocus.value = null;
    if (state === "gone") return;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    page.value?.querySelector<HTMLElement>(`[data-model-row="${CSS.escape(target.model)}"] [data-model-switch]`)?.focus();
}, {flush: "post"});
watch(selected, () => {
    pendingFocus.value = null;
});

// ---- 管理模型 ----
const managing = ref(false);
const manageId = ref<string | null>(null);
const manageProvider = computed(() => providers.value.find((provider) => provider.id === manageId.value) ?? null);
const manageWindow = ref<InstanceType<typeof ManageModelsDialog> | null>(null);
const candidates = ref<readonly ModelCandidate[] | null>(null);
const manageError = ref("");
const manageBusy = ref(false);
let manageToken = 0;

async function loadCandidates(provider: SnapshotProvider): Promise<void> {
    const token = (manageToken += 1);
    candidates.value = null;
    manageError.value = "";
    await Promise.all([props.store.loadRows(provider.id, "listed"), props.store.loadRows(provider.id, "available")]);
    if (token !== manageToken || !managing.value) return;
    const failure = props.store.rowsOf(provider.id, "listed").failure ?? props.store.rowsOf(provider.id, "available").failure;
    manageOpenedWith.value = props.store.rowsOf(provider.id, "listed").rows.map((model) => model.id);
    if (failure !== null) manageError.value = failureReason(port, failure);
    else candidates.value = [...props.store.rowsOf(provider.id, "listed").rows, ...props.store.rowsOf(provider.id, "available").rows].map((model) => ({id: model.id, name: model.name, vision: model.vision, reasoning: model.reasoning, incomplete: model.status === "incomplete", unknown: model.kind === "unknown"}));
}

const manageOpenedWith = ref<readonly string[]>([]);
async function openManage(provider: SnapshotProvider): Promise<void> {
    if (managing.value) {
        manageWindow.value?.raise();
        if (manageId.value === provider.id) return;
        if (!(await (manageWindow.value?.confirmDiscard() ?? Promise.resolve(true)))) return;
    }
    manageId.value = provider.id;
    manageOpenedWith.value = props.store.rowsOf(provider.id).rows.map((model) => model.id);
    managing.value = true;
    void loadCandidates(provider);
}

watch(managing, (open) => {
    if (!open) manageToken += 1;
});
watch(manageProvider, (provider) => {
    if (managing.value && provider === null) managing.value = false;
});

async function applyManage(provider: SnapshotProvider, change: {add: ModelCandidate[]; remove: string[]}): Promise<void> {
    const add: ModelConfig[] = change.add.map((item) => ({id: item.id, enabled: !item.incomplete}));
    manageBusy.value = true;
    const result = await props.store.call("setModels", {provider: provider.id, add, remove: change.remove});
    manageBusy.value = false;
    if (!result.ok) {
        manageError.value = failureReason(port, result.failure);
        return;
    }
    managing.value = false;
}

// ---- 删除服务商 ----
const removing = ref(false);
const removeId = ref<string | null>(null);
const removeOrigin = ref<"header" | "rail">("header");
let removeOpenedWith: SnapshotProvider | null = null;
const removeTarget = computed(() => providers.value.find((provider) => provider.id === removeId.value) ?? (removeId.value === null ? null : removeOpenedWith));

function openRemove(id: string, origin: "header" | "rail" = "header"): void {
    const target = providers.value.find((provider) => provider.id === id) ?? null;
    removeOrigin.value = origin;
    removeOpenedWith = target;
    removeId.value = target?.id ?? null;
    removing.value = target !== null;
}

const removeDescription = computed(() => {
    const target = removeTarget.value;
    if (target === null) return "";
    const known = props.store.rowsOf(target.id).rows;
    const affected = rolesUsing(roles.value, target.id).map((role) => {
        const model = known.find((item) => referenceOf(target.id, item.id) === role.model);
        return `${roleName(text, role)}（${model?.name ?? role.model}）`;
    });
    const models = text("remove.models", {count: target.modelCount});
    return affected.length === 0 ? models : `${models}${text("remove.roles", {roles: affected.join("、")})}`;
});

// ---- 打开时定向聚焦（输出 18） ----
watch([() => props.focus, snapshot], async ([focus, now]) => {
    if (focus === null || now === null) return;
    const target = props.takeFocus();
    if (target === null || (target === "add" && disabled.value)) return;
    if (target === "add") {
        await openConnect();
        return;
    }
    if (!now.providers.some((provider) => provider.id === target)) return;
    connecting.value = false;
    selected.value = target;
    await nextTick();
    await detailRef.value?.focusKey();
}, {immediate: true, flush: "post"});

let removal: Promise<string | null> | null = null;

function removeProvider(): void {
    const provider = removeTarget.value;
    if (provider === null) return;
    const others = providers.value.filter((item) => item.id !== provider.id);
    const index = providers.value.findIndex((item) => item.id === provider.id);
    const neighbour = index < 0 ? others[0] ?? null : others[index] ?? others[index - 1] ?? null;
    removal = (async () => {
        const result = await props.store.call("removeProvider", {id: provider.id});
        if (!result.ok) {
            report(subjectOf(provider), result.failure);
            return null;
        }
        return neighbour?.id ?? "add";
    })();
}

async function onRemoveClosed(): Promise<void> {
    const removed = removeId.value ?? undefined;
    const origin = removeOrigin.value;
    const pending = removal;
    removal = null;
    removeId.value = null;
    removeOpenedWith = null;
    const target = pending === null ? null : await pending;
    if (target === null) {
        await nextTick();
        if (origin === "header" && removed !== undefined && selected.value === removed) headerRef.value?.focusMore();
        else if (removed !== undefined) rail.value?.focusItem(removed);
        return;
    }
    if (removed !== undefined) await untilProviders((list) => !list.some((provider) => provider.id === removed));
    if (target === "add") {
        await openConnect();
        return;
    }
    selected.value = target;
    await nextTick();
    rail.value?.focusItem(target);
}
</script>

<template>
    <div ref="page" class="providers-page" data-models-providers-page>
        <p v-if="!store.available.value" class="providers-page__notice" role="status">{{ text("readOnly") }}</p>
        <p v-if="snapshot === null && store.available.value" class="providers-page__loading">{{ text("connection.key.loading") }}</p>

        <!-- 0 家空态：完整保留现版直连推荐、成本感受、代理提醒与“模型是什么？” -->
        <div v-else-if="snapshot !== null && providers.length === 0" class="providers-page__empty-wrap">
            <div class="providers-page__empty-card">
                <ConnectPanel inline :leavable="false" :panel="connect" :chatgpt="chatgpt" @leave="leaveConnect" @sign-in="signInChatgpt" />
            </div>
        </div>

        <!-- 有服务商：安静内侧栏（窄屏收成顶部下拉） + 右侧工作区 -->
        <div v-else-if="snapshot !== null" class="providers-page__split">
            <ProviderRail
                ref="rail"
                :providers="providers"
                :selected="connecting ? '' : selected"
                :checks="store.checks"
                :disabled="disabled"
                @select="selectTarget"
                @add="openConnect"
                @rename="onRailRename"
                @change-icon="onRailChangeIcon"
                @duplicate="onRailDuplicate"
                @open-advanced="onRailOpenAdvanced"
                @remove="(id) => openRemove(id, 'rail')"
            />

            <div class="providers-page__workspace">
                <div v-if="connecting" class="providers-page__connect-wrap">
                    <div class="providers-page__empty-card">
                        <ConnectPanel inline :leavable="providers.length > 0" :panel="connect" :chatgpt="chatgpt" @leave="leaveConnect" @sign-in="signInChatgpt" />
                    </div>
                </div>

                <AllModelsView
                    v-else-if="selected === ALL"
                    :providers="providers"
                    :rows="allRows.rows"
                    :loading="allRows.loading"
                    :failures="allRows.failures"
                    :checks="store.checks"
                    :disabled="disabled"
                    @edit="openEdit"
                    @load="(id) => store.loadRows(id)"
                />

                <ProviderDetail
                    v-else-if="current !== null"
                    ref="detailRef"
                    :provider="current"
                    :rows="store.rowsOf(current.id).rows"
                    :rows-loading="store.rowsOf(current.id).loading"
                    :rows-failure="rowsFailureOf(current)"
                    :template="templateOf(current)"
                    :checks="store.checks"
                    :role-usage="roleUsage(current)"
                    :disabled="disabled"
                    :reset-token="resetToken"
                    :check-error="checkError(current)"
                    :check-run="store.checkRuns.get(current.id) ?? null"
                    :detect="detectState(current)"
                    :source-error="sourceErrors.get(current.id) ?? ''"
                    :login-link="loginLinks.get(current.id) ?? ''"
                    :login-notice="loginNotices.get(current.id) ?? ''"
                    :login-busy="loginBusy.get(current.id) ?? null"
                    @login="startLogin(current)"
                    @cancel-login="cancelLogin(current)"
                    @logout="logout(current)"
                    @reload-rows="store.loadRows(current.id)"
                    @set-key="(value) => setKey(current!, value)"
                    @clear-key="clearKey(current)"
                    @update="(patch) => updateProvider(current!, patch)"
                    @toggle-model="(id, enabled) => toggleModel(current!, id, enabled)"
                    @check="(id) => store.check(current!.id, id)"
                    @check-all="checkAll(current)"
                    @detect="(model) => detectApi(current!, model)"
                    @cancel-detect="stopDetect"
                    @adopt="(api, connection) => adoptApi(current!, api, connection)"
                    @cancel-checks="store.cancel(current.id)"
                    @cancel-check="(id) => store.cancel(current!.id, id)"
                    @edit-model="(id) => void openEdit(current!.id, id)"
                    @add-model="void openEdit(current!.id, null)"
                    @manage="void openManage(current)"
                    @refresh-source="refreshSource(current)"
                    @remove="openRemove(current.id, 'header')"
                >
                    <template #identity>
                        <ProviderHeader
                            ref="headerRef"
                            :provider="current"
                            :taken-names="takenNamesBut(current.id)"
                            :builtin-keys="builtinKeys"
                            :status="currentStatus"
                            show-more
                            :disabled="disabled"
                            :icon-busy="iconBusy"
                            :icon-error="iconError"
                            :duplicating="duplicating"
                            @rename="(name) => renameProvider(current!, name)"
                            @set-icon="(icon) => setIcon(current!, icon)"
                            @duplicate="duplicateProvider(current)"
                            @open-advanced="detailRef?.openAdvanced()"
                            @remove="openRemove(current.id, 'header')"
                        />
                    </template>
                </ProviderDetail>
            </div>
        </div>

        <ModelEditDialog
            v-if="editProvider !== null"
            ref="editWindow"
            :key="`${editProvider.id}/${editTarget?.model ?? ''}`"
            open
            :model="editModel"
            :taken-ids="editRows.map((model) => model.id)"
            :busy="editBusy"
            :error="editError"
            @update:open="(open) => { if (!open) editTarget = null; }"
            @save="saveModel"
        />
        <ManageModelsDialog
            v-if="manageProvider !== null"
            ref="manageWindow"
            :key="manageProvider.id"
            :open="managing"
            :provider-name="manageProvider.name"
            :candidates="candidates"
            :current="manageOpenedWith"
            :role-usage="roleUsage(manageProvider)"
            :error="manageError"
            :busy="manageBusy"
            @update:open="(open) => (managing = open)"
            @done="(change) => applyManage(manageProvider!, change)"
        />
        <!-- 超过 20 个模型测全部先确认（不挡页面） -->
        <Popover
            v-if="checkShown !== null"
            :open="checkConfirm !== null"
            :anchor="checkAnchor"
            :label="text('models.confirmCheckAll.title', {provider: checkShown.name, count: String(checkShown.models.length)})"
            side="bottom"
            align="end"
            @update:open="(open: boolean) => { if (!open) checkConfirm = null; }"
        >
            <div class="providers-page__check-confirm" data-check-all-confirm>
                <strong>{{ text("models.confirmCheckAll.title", {provider: checkShown.name, count: String(checkShown.models.length)}) }}</strong>
                <p>{{ text("models.confirmCheckAll.description", {concurrency: String(CHECK_CONCURRENCY)}) }}</p>
                <div class="providers-page__check-actions">
                    <Button size="sm" variant="primary" data-check-all-start @click="confirmCheckAll">{{ text("models.confirmCheckAll.action") }}</Button>
                </div>
            </div>
        </Popover>
        <AlertDialog
            v-if="removeTarget !== null"
            v-model:open="removing"
            :title="text('remove.title', {name: removeTarget.name})"
            :description="removeDescription"
            :confirm-label="text('remove.confirm')"
            tone="danger"
            @confirm="removeProvider"
            @closed="onRemoveClosed"
        />
    </div>
</template>

<style scoped>
.providers-page {
    display: flex;
    height: 100%;
    min-height: 0;
    min-width: 0;
    flex-direction: column;
    container-type: inline-size;
    overflow: hidden;
}

.providers-page__notice {
    margin: 0 0 var(--space-3);
    flex: none;
    font-size: var(--text-xs);
    color: var(--status-warning);
}

.providers-page__loading {
    margin: 0;
    padding: var(--space-6) 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.providers-page__empty-wrap,
.providers-page__connect-wrap {
    display: flex;
    min-height: 0;
    flex: 1;
    justify-content: center;
    overflow-y: auto;
    padding: var(--space-3) 0 var(--space-6);
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--text-main) 14%, transparent) transparent;
}

.providers-page__empty-card {
    width: min(640px, 100%);
    height: fit-content;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 9%, transparent);
    overflow: hidden;
}

.providers-page__split {
    display: flex;
    min-height: 0;
    flex: 1;
    gap: 0;
    overflow: hidden;
}

.providers-page__workspace {
    display: flex;
    min-height: 0;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    padding-left: var(--space-5);
    overflow: hidden;
}

.providers-page__check-confirm {
    display: flex;
    width: 280px;
    max-width: 100%;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
}

.providers-page__check-confirm strong {
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.providers-page__check-confirm p {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.providers-page__check-actions {
    display: flex;
    justify-content: flex-end;
    padding-top: var(--space-1);
}

@container (max-width: 740px) {
    .providers-page__split {
        flex-direction: column;
    }

    .providers-page__workspace {
        padding-left: 0;
        padding-top: var(--space-3);
    }
}
</style>
