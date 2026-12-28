<script setup lang="ts">
import {referenceOf, rolesUsing} from "@notnotype/nb-models/config";
import type {ModelConfig} from "@notnotype/nb-models/config";
import type {ModelRow, SnapshotProvider, Template} from "@notnotype/nb-models/contract";
import {AlertDialog, Button, Popover} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {PROVIDER_ICON_FILES} from "nbook/ui/provider-icons";
import {usePageChrome} from "nbook/ui/settings/page-chrome";

import {ROLES_SECTION} from "../../shared/settings";
import type {ConnectPanelState} from "../connect/panel-state";
import {CHECK_CONCURRENCY, CHECK_CONFIRM_ABOVE, detailText} from "../models-store";
import type {ModelsFailure, ModelsRemote, ModelsStore} from "../models-store";
import {readModelsPolishVariant} from "../polish-variant";
import type {ModelsPolishVariant} from "../polish-variant";
import {hasRoleAttention, providerStatusOf} from "../provider-status";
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
    /** 向设置窗口报告浮动编辑/挑模型窗口是否有未保存改动（`context.dirty`）。 */
    setDirty?: (value: boolean) => void;
    /** 打开设置时要定位到的东西（页面上下文的 `focus`，settings-pages.md 输出 18）；数据到了再经 `takeFocus` 取走。 */
    focus?: string | null;
    /** 取走 `focus` 并清空（页面上下文的 `takeFocus`）。写成函数类型，避免开发模式下运行时校验报类型不符。 */
    takeFocus?: () => string | null;
    /** 在系统浏览器里打开授权页，交回是否被拦下；不给时一律当作被拦下并显示链接。 */
    openExternal?: (href: string) => "opened" | "blocked";
    /** 评审期画法：缺省读网址参数 `?variant=b`（缺省 `"a"`），测试可显式传入。 */
    variant?: ModelsPolishVariant;
}>(), {setDirty: () => undefined, focus: null, takeFocus: () => null, openExternal: () => "blocked" as const, variant: () => readModelsPolishVariant()});

const text = useModelsText();
const port = useText();
const chrome = usePageChrome();
const snapshot = props.store.snapshot;
const providers = computed(() => snapshot.value?.providers ?? []);
const roles = computed(() => snapshot.value?.roles ?? []);
const disabled = computed(() => !props.store.available.value || !props.writable);

function accessCueOf(provider: SnapshotProvider): {readonly label: string; readonly icon: string} {
    if (provider.key.kind === "login") {
        const label = provider.key.state === "signed-in" && provider.key.account !== null
            ? `${text("connection.access.login")} · ${provider.key.account}`
            : text("connection.access.login");
        return {label, icon: "i-lucide-user-round-check"};
    }
    if (provider.auth === "none" || provider.key.kind === "keyless") {
        return {label: text("connection.access.keyless"), icon: "i-lucide-cpu"};
    }
    if (provider.key.kind === "env") {
        return {label: text("connection.access.env"), icon: "i-lucide-key-round"};
    }
    return {label: text("connection.access.apiKey"), icon: "i-lucide-key-round"};
}

// 任一角色未绑定或绑定的模型/服务商不可用时，在“谁来做”入口显示红点提醒，并同步现状摘要（主力模型与已配档位）给方案 B 入口卡。
watchEffect(() => {
    const now = snapshot.value;
    const alert = now !== null && hasRoleAttention(now, props.store.checks) ? text("roles.attentionAlert") : null;
    chrome?.setSectionAlert(ROLES_SECTION, alert);
    if (now === null) {
        chrome?.setSectionSummary(ROLES_SECTION, null);
        return;
    }
    const list = now.roles;
    const bound = list.filter((role) => role.model !== null).length;
    const main = list.find((role) => role.id === "main") ?? list[0] ?? null;
    if (main?.model !== null && main?.model !== undefined) {
        const slash = main.model.indexOf("/");
        const pid = slash > 0 ? main.model.slice(0, slash) : "";
        const mid = slash > 0 ? main.model.slice(slash + 1) : main.model;
        const cached = pid === "" ? undefined : props.store.rowsOf(pid).rows.find((row) => row.id === mid);
        const shortName = cached?.name ?? mid.slice(mid.lastIndexOf("/") + 1);
        chrome?.setSectionSummary(ROLES_SECTION, text("list.rolesSummaryMain", {model: shortName, bound: String(bound), total: String(list.length)}));
    } else {
        chrome?.setSectionSummary(ROLES_SECTION, text("list.rolesSummaryUnbound", {bound: String(bound), total: String(list.length)}));
    }
});

const subView = computed(() => chrome?.subView.value ?? null);
const railMode = computed(() => subView.value?.mode === "rail");
const drillMode = computed(() => subView.value?.mode === "drill");
const externalSubView = computed(() => railMode.value && subView.value !== null && subView.value.active.value !== "providers");
const railSubViews = computed(() => (railMode.value && subView.value !== null ? subView.value.items.value : []));

const subViewInner = ref<HTMLElement | null>(null);
let detachSubView: (() => void) | null = null;
watch([subViewInner, subView], ([el, channel]) => {
    detachSubView?.();
    detachSubView = null;
    if (el !== null && channel !== null && channel.mode === "rail") {
        detachSubView = channel.attachSubViewTarget(el);
    }
}, {immediate: true});
onBeforeUnmount(() => {
    detachSubView?.();
    detachSubView = null;
});

onMounted(() => {
    void props.store.start();
    if (!externalSubView.value) void props.store.loadTemplates();
});
watch([() => props.store.available.value, externalSubView], ([ready, ext]) => {
    if (ready && !ext && props.store.templates.value === null) void props.store.loadTemplates();
});

// ---- 选中哪一家（服务商 id 或 `"all"`） ----
const ALL = "all";
const selected = ref<string>("");
const connecting = ref(false);
const current = computed(() => providers.value.find((provider) => provider.id === selected.value) ?? null);
const currentStatus = computed(() => (current.value === null ? null : providerStatusOf(current.value, props.store.checks, text)));
const railSelected = computed(() => {
    if (externalSubView.value && subView.value !== null) return `sub:${subView.value.active.value}`;
    return connecting.value ? "" : selected.value;
});

// 第一次拿到快照且当前不在外部子视图时选中第一家；选中的那家被删（别处删的也算）时落到第一家（都删完时清空）。
watch([snapshot, externalSubView], ([now, ext], [before]) => {
    if (now === null || ext) return;
    if (before === null || before === undefined || selected.value === "") {
        if (selected.value === "") selected.value = now.providers[0]?.id ?? "";
        return;
    }
    if (selected.value !== ALL && !now.providers.some((provider) => provider.id === selected.value)) {
        selected.value = now.providers[0]?.id ?? "";
    }
}, {immediate: true});

const page = ref<HTMLElement | null>(null);
const rail = ref<InstanceType<typeof ProviderRail> | null>(null);
// 详情与头部按服务商 id 各自独立挂载，ref 按 id 存 Map 避免切换时旧组件卸载覆盖新组件引用。
const detailRefs = new Map<string, InstanceType<typeof ProviderDetail>>();
const headerRefs = new Map<string, InstanceType<typeof ProviderHeader>>();
function bindDetailRef(id: string, instance: unknown): void {
    if (instance !== null && instance !== undefined) detailRefs.set(id, instance as InstanceType<typeof ProviderDetail>);
    else detailRefs.delete(id);
}
function bindHeaderRef(id: string, instance: unknown): void {
    if (instance !== null && instance !== undefined) headerRefs.set(id, instance as InstanceType<typeof ProviderHeader>);
    else headerRefs.delete(id);
}

function selectTarget(id: string): void {
    connecting.value = false;
    selected.value = id;
    if (externalSubView.value) subView.value?.select("providers");
}

function selectSubView(id: string): void {
    connecting.value = false;
    subView.value?.select(id);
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

// ---- 名字、图标、复制与右键菜单快捷入口（异步写入态按服务商 id 隔离，切家不串台）----
const iconBusy = ref(new Set<string>());
const iconErrors = ref(new Map<string, string>());
const duplicating = ref(new Set<string>());

function setFlag(setRef: {value: Set<string>}, id: string, on: boolean): void {
    const next = new Set(setRef.value);
    if (on) next.add(id);
    else next.delete(id);
    setRef.value = next;
}

async function renameProvider(provider: SnapshotProvider, name: string): Promise<void> {
    if (disabled.value) return;
    await updateProvider(provider, {name});
}
async function setIcon(provider: SnapshotProvider, icon: Parameters<ModelsRemote["setIcon"]>[0]["icon"]): Promise<void> {
    if (disabled.value) return;
    setFlag(iconBusy, provider.id, true);
    setEntry(iconErrors, provider.id, null);
    const result = await props.store.call("setIcon", {provider: provider.id, icon});
    setFlag(iconBusy, provider.id, false);
    if (!result.ok) {
        const message = result.failure.code === "icon-rejected" ? text("header.icon.errors.rejected", {detail: detailText(result.failure.detail)}) : failureReason(port, result.failure);
        setEntry(iconErrors, provider.id, message);
    }
}
async function duplicateProvider(provider: SnapshotProvider): Promise<void> {
    if (disabled.value) return;
    setFlag(duplicating, provider.id, true);
    const result = await props.store.call("duplicateProvider", {id: provider.id});
    setFlag(duplicating, provider.id, false);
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
        report(subjectOf(provider), result.failure, provider.id);
        return;
    }
    await openProvider(result.value.id);
}

/** 选中一家并把焦点放到侧栏里它那一项：写入返回可能早于快照，先等这家出现。 */
async function openProvider(id: string): Promise<void> {
    if (externalSubView.value) subView.value?.select("providers");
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
    await headerRefs.get(id)?.startRename();
}

async function onRailChangeIcon(id: string): Promise<void> {
    selectTarget(id);
    await nextTick();
    headerRefs.get(id)?.openIconPicker();
}

function onRailDuplicate(id: string): void {
    const provider = providers.value.find((item) => item.id === id);
    if (provider !== undefined) void duplicateProvider(provider);
}

async function onRailOpenAdvanced(id: string): Promise<void> {
    selectTarget(id);
    await nextTick();
    await detailRefs.get(id)?.openAdvanced();
}

// ---- 写入 ----
const resetTokens = ref(new Map<string, number>());
function report(subject: string, failure: ModelsFailure, providerId?: string): void {
    props.reportWriteFailure(subject, {reason: failureReason(port, failure), ...failureDetail(failure), uncertain: failure.code === "unknown-outcome"});
    if (providerId !== undefined) {
        const next = new Map(resetTokens.value);
        next.set(providerId, (next.get(providerId) ?? 0) + 1);
        resetTokens.value = next;
    }
}
const subjectOf = (provider: SnapshotProvider): string => text("subject.provider", {name: provider.name});

const sourceErrors = ref(new Map<string, string>());
async function refreshSource(provider: SnapshotProvider): Promise<void> {
    if (disabled.value) return;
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
    if (disabled.value) return;
    const result = await tracked(props.store.call("setKey", {provider: provider.id, value}));
    if (!result.ok) report(text("subject.key", {provider: provider.name}), result.failure, provider.id);
}

async function clearKey(provider: SnapshotProvider): Promise<void> {
    if (disabled.value) return;
    const result = await tracked(props.store.call("clearKey", {provider: provider.id}));
    if (!result.ok) report(text("subject.key", {provider: provider.name}), result.failure, provider.id);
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
    if (disabled.value || loginBusy.value.has(provider.id)) return;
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
    if (disabled.value) return;
    setEntry(loginLinks, provider.id, null);
    const result = await props.store.call("cancelLogin", {provider: provider.id});
    if (!result.ok) report(text("subject.login", {provider: provider.name}), result.failure);
}
async function logout(provider: SnapshotProvider): Promise<void> {
    if (disabled.value || loginBusy.value.has(provider.id)) return;
    setEntry(loginBusy, provider.id, "logout");
    const result = await props.store.call("logout", {provider: provider.id}).finally(() => setEntry(loginBusy, provider.id, null));
    if (!result.ok) {
        report(text("subject.login", {provider: provider.name}), result.failure);
        return;
    }
    setEntry(loginNotices, provider.id, result.value.revoked ? null : text("connection.login.notRevoked"));
}

async function updateProvider(provider: SnapshotProvider, patch: ProviderPatch): Promise<void> {
    if (disabled.value) return;
    const result = await tracked(props.store.call("updateProvider", {id: provider.id, patch}));
    if (!result.ok) report(subjectOf(provider), result.failure, provider.id);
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
    if (disabled.value) return;
    detectController?.abort();
    const controller = new AbortController();
    detectController = controller;
    detection.value = {provider: provider.id, state: {status: "running"}};
    await Promise.allSettled([...pendingWrites]);
    if (controller.signal.aborted || disabled.value) return;
    const result = await props.store.call("detectApi", {provider: provider.id, ...(model === undefined ? {} : {model})}, {signal: controller.signal});
    if (controller.signal.aborted) return;
    detectController = null;
    detection.value = {provider: provider.id, state: result.ok ? {status: "done", detection: result.value} : {status: "failed", code: result.failure.code, reason: failureReason(port, result.failure)}};
}
async function adoptApi(provider: SnapshotProvider, api: NonNullable<ProviderPatch["api"]>, connection: string): Promise<void> {
    if (disabled.value) return;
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
let checkConfirmToken = 0;
function checkModel(provider: string, id: string): void {
    if (disabled.value) return;
    void props.store.check(provider, id);
}
async function checkAll(provider: SnapshotProvider): Promise<void> {
    if (disabled.value) return;
    if (checkConfirm.value !== null) {
        checkConfirm.value = null;
        return;
    }
    const token = (checkConfirmToken += 1);
    const models = await props.store.checkTargets(provider.id);
    if (disabled.value || !providers.value.some((item) => item.id === provider.id) || models.length === 0) return;
    if (models.length <= CHECK_CONFIRM_ABOVE) {
        void props.store.checkAll(provider.id, models);
        return;
    }
    // 超过 20 个模型的确认浮层只能落在点它的那一家：在途期间换家或进入接一家时直接丢弃。
    if (token !== checkConfirmToken || connecting.value || selected.value !== provider.id) return;
    checkAnchor.value = page.value?.querySelector<HTMLElement>(`[data-provider-detail="${CSS.escape(provider.id)}"] [data-models-check-all]`) ?? null;
    if (checkAnchor.value === null) return;
    checkConfirm.value = {provider: provider.id, name: provider.name, models};
}
function confirmCheckAll(): void {
    const target = checkConfirm.value;
    checkConfirm.value = null;
    if (target === null || disabled.value || selected.value !== target.provider) return;
    void props.store.checkAll(target.provider, target.models);
    void focusCheckButton(target.provider);
}
async function focusCheckButton(providerId: string): Promise<void> {
    await nextTick();
    page.value?.querySelector<HTMLElement>(`[data-provider-detail="${CSS.escape(providerId)}"] :is([data-models-cancel], [data-models-check-all])`)?.focus();
}
watch([selected, connecting], () => {
    checkConfirmToken += 1;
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
    if (disabled.value) return;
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
    if (disabled.value) return;
    if (externalSubView.value) subView.value?.select("providers");
    if (onModelPage.value && mainBound.value) props.connect.reset();
    connecting.value = true;
    await props.connect.load();
    await nextTick();
    page.value?.querySelector<HTMLElement>("[data-connect-page] input, [data-connect-provider], [data-connect-model]")?.focus();
}

const chatgpt = computed(() => (templates.value?.some((template) => template.id === "chatgpt" && template.addable) === true ? {added: providers.value.some((provider) => provider.key.kind === "login")} : null));
const addingChatgpt = ref(false);
async function signInChatgpt(): Promise<void> {
    if (disabled.value || addingChatgpt.value) return;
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
    await detailRefs.get(id)?.focusKey();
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
    if (disabled.value) return;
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
    if (disabled.value) return;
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
    if (disabled.value) return;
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
    if (disabled.value) return;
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

// 浮动编辑模型或挑模型窗口有未保存改动时告知设置窗口，避免离开“服务商与模型”或关闭设置窗口时悄悄丢改动。
watchEffect(() => {
    const dirty = (editTarget.value !== null && editWindow.value?.dirty === true)
        || (managing.value && manageWindow.value?.dirty === true);
    props.setDirty(dirty);
});
onBeforeUnmount(() => props.setDirty(false));

// ---- 删除服务商 ----
const removing = ref(false);
const removeId = ref<string | null>(null);
const removeOrigin = ref<"header" | "rail">("header");
let removeOpenedWith: SnapshotProvider | null = null;
const removeTarget = computed(() => providers.value.find((provider) => provider.id === removeId.value) ?? (removeId.value === null ? null : removeOpenedWith));

function openRemove(id: string, origin: "header" | "rail" = "header"): void {
    if (disabled.value) return;
    const target = providers.value.find((provider) => provider.id === id) ?? null;
    removeOrigin.value = origin;
    removeOpenedWith = target;
    removeId.value = target?.id ?? null;
    removing.value = target !== null;
}

// 切到只读态（例如从“所有作品”切到“这本书”或远程服务断开）时统一收起所有写入窗口、浮层与确认框；
// 有未保存改动的编辑/挑模型窗口在切层前已由设置窗口的放弃确认保护，不会悄悄丢改动。
watch(disabled, (off) => {
    if (!off) return;
    checkConfirmToken += 1;
    editTarget.value = null;
    managing.value = false;
    checkConfirm.value = null;
    removing.value = false;
    stopDetect();
    if (providers.value.length > 0) connecting.value = false;
});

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
    await detailRefs.get(target)?.focusKey();
}, {immediate: true, flush: "post"});

let removal: Promise<{readonly neighbour: string; readonly wasSelected: boolean} | null> | null = null;

function removeProvider(): void {
    if (disabled.value) return;
    const provider = removeTarget.value;
    if (provider === null) return;
    const others = providers.value.filter((item) => item.id !== provider.id);
    const index = providers.value.findIndex((item) => item.id === provider.id);
    const neighbour = index < 0 ? others[0] ?? null : others[index] ?? others[index - 1] ?? null;
    const wasSelected = selected.value === provider.id;
    removal = (async () => {
        const result = await props.store.call("removeProvider", {id: provider.id});
        if (!result.ok) {
            report(subjectOf(provider), result.failure, provider.id);
            return null;
        }
        return {neighbour: neighbour?.id ?? "add", wasSelected};
    })();
}

async function onRemoveClosed(): Promise<void> {
    const removed = removeId.value ?? undefined;
    const origin = removeOrigin.value;
    const pending = removal;
    removal = null;
    removeId.value = null;
    removeOpenedWith = null;
    const outcome = pending === null ? null : await pending;
    if (outcome === null) {
        await nextTick();
        if (origin === "header" && removed !== undefined && selected.value === removed) headerRefs.get(removed)?.focusMore();
        else if (removed !== undefined) rail.value?.focusItem(removed);
        return;
    }
    if (removed !== undefined) await untilProviders((list) => !list.some((provider) => provider.id === removed));
    if (outcome.neighbour === "add") {
        await openConnect();
        return;
    }
    // 删掉不是当前查看的那家时，保持右侧当前选中的服务商不动，只把焦点移到被删项的相邻侧栏项。
    if (outcome.wasSelected) selected.value = outcome.neighbour;
    await nextTick();
    rail.value?.focusItem(outcome.neighbour);
}
</script>

<template>
    <div ref="page" class="providers-page" data-models-providers-page>
        <p v-if="!store.available.value" class="providers-page__notice" role="status">{{ text("readOnly") }}</p>
        <p v-if="snapshot === null && store.available.value" class="providers-page__loading">{{ text("connection.key.loading") }}</p>

        <!-- 方案 B（drill）：打开即是服务商，顶部放两张展示实时现状的入口卡，点进下一层 -->
        <div
            v-if="snapshot !== null && drillMode && subView !== null && subView.items.value.length > 0"
            class="providers-page__entries"
            data-models-entries
        >
            <button
                v-for="item in subView.items.value"
                :key="item.id"
                type="button"
                class="providers-page__entry-card nb-ui-focus-ring"
                :aria-label="item.alert ? `${item.label}, ${item.alert}` : item.label"
                :title="item.alert ?? undefined"
                :data-models-entry="item.id"
                @click="subView.select(item.id)"
            >
                <span class="providers-page__entry-icon-box" aria-hidden="true">
                    <span :class="item.icon" class="providers-page__entry-icon" />
                </span>
                <span class="providers-page__entry-body">
                    <span class="providers-page__entry-title-row">
                        <span class="providers-page__entry-title">{{ item.label }}</span>
                        <span
                            v-if="item.alert"
                            class="providers-page__entry-dot"
                            data-tone="danger"
                            data-nav-alert-dot
                            aria-hidden="true"
                        />
                    </span>
                    <span class="providers-page__entry-summary">{{ item.summary || item.alert || "" }}</span>
                </span>
                <span class="i-lucide-chevron-right providers-page__entry-arrow" aria-hidden="true" />
            </button>
        </div>

        <!-- 0 家空态与有服务商共用同一块 workspace 里的 ConnectPanel，避免首次接通（0→1）或回滚（1→0）重建面板丢焦点 -->
        <div v-if="snapshot !== null" class="providers-page__split" :class="{'providers-page__split--empty': providers.length === 0 && railSubViews.length === 0 && !externalSubView}">
            <ProviderRail
                v-if="providers.length > 0 || railSubViews.length > 0 || externalSubView"
                key="rail"
                ref="rail"
                :providers="providers"
                :selected="railSelected"
                :sub-views="railSubViews"
                :checks="store.checks"
                :disabled="disabled"
                @select="selectTarget"
                @select-sub="selectSubView"
                @add="openConnect"
                @rename="onRailRename"
                @change-icon="onRailChangeIcon"
                @duplicate="onRailDuplicate"
                @open-advanced="onRailOpenAdvanced"
                @remove="(id) => openRemove(id, 'rail')"
            />

            <div key="workspace" class="providers-page__workspace">
                <!-- 方案 A（rail）：左栏常驻时，“谁来做 / 保护与压缩”直接经 Teleport 挂进右侧工作区 -->
                <div
                    v-show="externalSubView"
                    class="providers-page__subview-host"
                    data-models-subview-host
                >
                    <div ref="subViewInner" class="providers-page__subview-inner" />
                </div>

                <div v-if="!externalSubView && connecting" class="providers-page__connect-wrap" :inert="disabled || undefined">
                    <div class="providers-page__empty-card">
                        <ConnectPanel inline :leavable="providers.length > 0" :panel="connect" :chatgpt="chatgpt" @leave="leaveConnect" @sign-in="signInChatgpt" />
                    </div>
                </div>

                <!-- 方案 A 切到“谁来做 / 保护与压缩”时只用 v-show 藏起已挂的详情，保留模型表滚动位置与展开状态；冷启动直跳时 selected 为空，这里不挂载、不发请求（B-04）。 -->
                <div
                    v-else-if="!connecting && (selected === ALL || current !== null)"
                    v-show="!externalSubView"
                    class="providers-page__main-pane"
                >
                    <AllModelsView
                        v-if="selected === ALL"
                        :providers="providers"
                        :rows="allRows.rows"
                        :loading="allRows.loading"
                        :failures="allRows.failures"
                        :checks="store.checks"
                        :disabled="disabled"
                        @edit="openEdit"
                        @load="(id) => store.loadRows(id)"
                    />

                    <!-- 按服务商 id 各自独立挂载并把回调绑定在 active 上，切换或被删时草稿/确认条/异步写绝不串到另一家 -->
                    <template v-else-if="current !== null">
                        <ProviderDetail
                            v-for="active in [current]"
                        :key="active.id"
                        :ref="(el) => bindDetailRef(active.id, el)"
                        :provider="active"
                        :rows="store.rowsOf(active.id).rows"
                        :rows-loading="store.rowsOf(active.id).loading"
                        :rows-failure="rowsFailureOf(active)"
                        :template="templateOf(active)"
                        :checks="store.checks"
                        :role-usage="roleUsage(active)"
                        :disabled="disabled"
                        :reset-token="resetTokens.get(active.id) ?? 0"
                        :check-error="checkError(active)"
                        :check-run="store.checkRuns.get(active.id) ?? null"
                        :detect="detectState(active)"
                        :source-error="sourceErrors.get(active.id) ?? ''"
                        :login-link="loginLinks.get(active.id) ?? ''"
                        :login-notice="loginNotices.get(active.id) ?? ''"
                        :login-busy="loginBusy.get(active.id) ?? null"
                        :variant="variant"
                        @login="startLogin(active)"
                        @cancel-login="cancelLogin(active)"
                        @logout="logout(active)"
                        @reload-rows="store.loadRows(active.id)"
                        @set-key="(value) => setKey(active, value)"
                        @clear-key="clearKey(active)"
                        @update="(patch) => updateProvider(active, patch)"
                        @toggle-model="(id, enabled) => toggleModel(active, id, enabled)"
                        @check="(id) => checkModel(active.id, id)"
                        @check-all="checkAll(active)"
                        @detect="(model) => detectApi(active, model)"
                        @cancel-detect="stopDetect"
                        @adopt="(api, connection) => adoptApi(active, api, connection)"
                        @cancel-checks="store.cancel(active.id)"
                        @cancel-check="(id) => store.cancel(active.id, id)"
                        @edit-model="(id) => void openEdit(active.id, id)"
                        @add-model="void openEdit(active.id, null)"
                        @manage="void openManage(active)"
                        @refresh-source="refreshSource(active)"
                        @remove="openRemove(active.id, 'header')"
                        @focus-header-summary="headerRefs.get(active.id)?.focusConnectionSummary()"
                    >
                        <template #identity="{connectionOpen, canToggleConnection, toggleConnection}">
                            <ProviderHeader
                                :key="active.id"
                                :ref="(el) => bindHeaderRef(active.id, el)"
                                :provider="active"
                                :taken-names="takenNamesBut(active.id)"
                                :builtin-keys="builtinKeys"
                                :status="currentStatus"
                                :access-label="variant === 'a' ? accessCueOf(active).label : ''"
                                :access-icon="variant === 'a' ? accessCueOf(active).icon : ''"
                                :connection-action="variant === 'a' ? {open: connectionOpen, canCollapse: canToggleConnection} : null"
                                show-more
                                :disabled="disabled"
                                :icon-busy="iconBusy.has(active.id)"
                                :icon-error="iconErrors.get(active.id) ?? ''"
                                :duplicating="duplicating.has(active.id)"
                                @rename="(name) => renameProvider(active, name)"
                                @set-icon="(icon) => setIcon(active, icon)"
                                @duplicate="duplicateProvider(active)"
                                @open-advanced="detailRefs.get(active.id)?.openAdvanced()"
                                @toggle-connection="toggleConnection"
                                @remove="openRemove(active.id, 'header')"
                            />
                        </template>
                    </ProviderDetail>
                    </template>
                </div>
            </div>
        </div>

        <ModelEditDialog
            v-if="editProvider !== null"
            ref="editWindow"
            :key="`${editProvider.id}/${editTarget?.model ?? ''}`"
            open
            :model="editModel"
            :taken-ids="editRows.map((model) => model.id)"
            :included-in-plan="editProvider.key.kind === 'login'"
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
    padding: var(--space-3) 4px var(--space-6);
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

.providers-page__main-pane {
    display: flex;
    min-height: 0;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    overflow: hidden;
}

.providers-page__subview-host {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding: 2px 4px 24px;
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--text-main) 14%, transparent) transparent;
}

.providers-page__subview-inner {
    display: flex;
    width: 100%;
    max-width: 760px;
    flex-direction: column;
    gap: 28px;
}

/* 方案 B（drill）：顶部并排两张带现状摘要的入口卡，零底槽、四边留出阴影安全边距。 */
.providers-page__entries {
    display: grid;
    flex: none;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-bottom: 12px;
    padding: 2px 4px 2px;
}

.providers-page__entry-card {
    display: flex;
    min-height: 52px;
    min-width: 0;
    align-items: center;
    gap: 11px;
    padding: 8px 12px;
    border: 0;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.providers-page__entry-card:hover {
    background: color-mix(in srgb, var(--panel-surface) 94%, var(--text-main) 3%);
    box-shadow: 0 0 0 var(--border-w) color-mix(in srgb, var(--text-main) 18%, var(--divider)), 0 1px 4px color-mix(in srgb, var(--shadow-color) 11%, transparent);
}

.providers-page__entry-icon-box {
    display: inline-flex;
    width: 28px;
    height: 28px;
    flex: none;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 5.5%, transparent);
    color: var(--text-secondary);
}

.providers-page__entry-icon {
    width: 15px;
    height: 15px;
}

.providers-page__entry-body {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 1px;
}

.providers-page__entry-title-row {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.providers-page__entry-title {
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 18px;
    color: var(--text-main);
}

.providers-page__entry-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-danger);
    flex: none;
}

.providers-page__entry-summary {
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 17px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}

.providers-page__entry-arrow {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

.providers-page__entry-card:hover .providers-page__entry-arrow {
    color: var(--accent-text);
    transform: translateX(1px);
}

@container (max-width: 560px) {
    .providers-page__entries {
        grid-template-columns: minmax(0, 1fr);
        gap: 8px;
    }
}

.providers-page__split--empty .providers-page__workspace {
    padding-left: 0;
    padding-top: 0;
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
