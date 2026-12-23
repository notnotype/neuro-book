<script setup lang="ts">
import {referenceOf, rolesUsing} from "@notnotype/nb-models/config";
import type {ModelConfig} from "@notnotype/nb-models/config";
import {PROVIDER_ICON_FILES} from "nbook/ui/provider-icons";
import type {ModelRow, SnapshotProvider, Template} from "@notnotype/nb-models/contract";
import {AlertDialog, Button, Popover} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import type {ConnectPanelState} from "../connect/panel-state";
import {CHECK_CONCURRENCY, CHECK_CONFIRM_ABOVE, detailText} from "../models-store";
import type {ModelsFailure, ModelsRemote, ModelsStore} from "../models-store";
import {failureDetail, failureReason, roleName, useModelsText} from "../text";
import AllModelsView from "./AllModelsView.vue";
import type {ApiDetectState} from "./ApiDetectResults.vue";
import ConnectPanel from "./connect/ConnectPanel.vue";
import ManageModelsDialog from "./ManageModelsDialog.vue";
import type {ModelCandidate} from "./ManageModelsDialog.vue";
import ModelEditDialog from "./ModelEditDialog.vue";
import ProviderDetail from "./ProviderDetail.vue";
import ProviderEntry from "./ProviderEntry.vue";
import ProviderHeader from "./ProviderHeader.vue";

/**
 * “服务商”这一段（docs/specs/models/settings-pages.md 输出 1 到 12、15 到 17）：一张卡片一家一行，点开就地改；“接上一家”与对话旁
 * 的“接上模型”是同一套步子（connect.md），在卡片上面走完。读写都经数据模块；写失败交给窗口通知（`reportWriteFailure`），控件
 * 随后以快照为准。
 */
type ProviderPatch = Parameters<ModelsRemote["updateProvider"]>[0]["patch"];

const props = withDefaults(defineProps<{
    store: ModelsStore;
    /** “接上一家”的状态：设置页自己的一份，与对话旁的面板分开，关掉窗口再打开时填到一半的还在。 */
    connect: ConnectPanelState;
    /** 当前标签那一层能不能写（页面上下文的 `writable`）。 */
    writable: boolean;
    /** 写失败交给窗口通知（页面上下文的 `reportWriteFailure`）。 */
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 打开设置时要定位到的东西（页面上下文的 `focus`，settings-pages.md 输出 18）；数据到了再经 `takeFocus` 取走。 */
    focus?: string | null;
    /** 取走 `focus` 并清空（页面上下文的 `takeFocus`）。写成函数类型：写成 `SettingsPageContext["takeFocus"]` 时，Vue 编译器按方法的返回值生成运行时校验（String | Null），开发模式下传函数会报类型不符。 */
    takeFocus?: () => string | null;
    /**
     * 在系统浏览器里打开地址（窗口导航服务的 `openExternal`），交回是否被拦下：用 ChatGPT 登录时打开授权页。不给时一律当作被拦下，
     * 授权页地址显示成链接让用户自己点。
     */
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
    // 地区与内置图标取自模板表。
    void props.store.loadTemplates();
});

// ---- 展开哪一家 ----
/** 展开着的服务商 id；`NONE` 是都收着，`ALL` 是卡片换成“全部模型”。 */
const NONE = "";
const ALL = "all";
const selected = ref<string>(NONE);
const current = computed(() => providers.value.find((provider) => provider.id === selected.value) ?? null);
// 第一次拿到快照时展开第一家；展开着的那家被删了（别处删的也算）时都收着。
watch(snapshot, (now, before) => {
    if (now === null) return;
    if (before === null || before === undefined) {
        if (selected.value === NONE) selected.value = now.providers[0]?.id ?? NONE;
        return;
    }
    if (selected.value !== ALL && !now.providers.some((provider) => provider.id === selected.value)) selected.value = NONE;
}, {immediate: true});
const toggle = (id: string): void => {
    selected.value = selected.value === id ? NONE : id;
};
const page = ref<HTMLElement | null>(null);
/** 某一家那一行里的元素。收起的动画里上一家的详情还在页面上，所以都从那一行里找，不在整页里找。 */
const within = (id: string, selector: string): HTMLElement | null => page.value?.querySelector<HTMLElement>(`[data-provider-item="${CSS.escape(id)}"]`)?.querySelector<HTMLElement>(selector) ?? null;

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
// 这家的版本变了（别处改了、自己写了）就重读；模板表也在页面打开时读好（地区与协议要用）。
watch(() => current.value?.modelsRevision, () => {
    if (current.value !== null) void props.store.loadRows(current.value.id);
}, {immediate: true});
watch(current, (provider) => {
    if (provider !== null) void props.store.loadRows(provider.id);
});
/** “全部模型”要的各家行与读取状态（数据模块按服务商缓存）。 */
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
/** 内置图标可选的键：模板用到的 logo，且图标表里有。 */
const builtinKeys = computed(() => [...new Set((templates.value ?? []).flatMap((template) => (template.logo !== null && template.logo in PROVIDER_ICON_FILES ? [template.logo] : [])))].sort());
const takenNamesBut = (id: string): Set<string> => new Set(providers.value.filter((provider) => provider.id !== id).map((provider) => provider.name.trim().toLowerCase()));

// ---- 名字、图标、复制 ----
const iconBusy = ref(false);
const iconError = ref("");
const duplicating = ref(false);
// 换一家服务商时上一家的图标失败不再显示。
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
        // 密钥没复制成功：副本在，展开它并说明；别的失败照常通知。
        if (result.failure.code === "partially-applied") {
            const id = (result.failure.detail as {id?: string}).id;
            if (id !== undefined) selected.value = id;
            const copy = providers.value.find((item) => item.id === id)?.name ?? provider.name;
            props.reportWriteFailure(subjectOf(provider), {reason: text("header.keyNotCopied", {name: copy}), uncertain: false});
            return;
        }
        report(subjectOf(provider), result.failure);
        return;
    }
    await openProvider(result.value.id);
}
/** 展开一家并把焦点放到它那一行：写入的返回可能早于快照，等这家出现。 */
async function openProvider(id: string): Promise<void> {
    selected.value = id;
    await untilProviders((list) => list.some((provider) => provider.id === id));
    selected.value = id;
    await nextTick();
    within(id, "[data-provider-toggle]")?.focus();
}
/** 等快照里的服务商名单满足条件；页面卸载后不再等到，后面的步骤也就不做。 */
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

// ---- 写入 ----
/** 写入失败交给窗口通知；`partially-applied` 之外失败的控件随快照回到实际值。 */
/** 写失败后详情里的输入框回到实际值（输出 15）：快照没变时它们自己看不出要回去，靠这个序号。 */
const resetToken = ref(0);
function report(subject: string, failure: ModelsFailure): void {
    props.reportWriteFailure(subject, {reason: failureReason(port, failure), ...failureDetail(failure), uncertain: failure.code === "unknown-outcome"});
    resetToken.value += 1;
}
const subjectOf = (provider: SnapshotProvider): string => text("subject.provider", {name: provider.name});

/**
 * 重新拉取列表：受理即回，结果经快照的 `source` 显示在模型区。没受理（没有可用的密钥、设置读不到、服务商不在了）的原因写在模型区的
 * 来源一行下，不走“设置没保存”的通知：这不是一次写入，输入框也不用回到实际值。
 */
const sourceErrors = ref(new Map<string, string>());
async function refreshSource(provider: SnapshotProvider): Promise<void> {
    const result = await props.store.call("refreshSource", {provider: provider.id});
    const next = new Map(sourceErrors.value);
    if (result.ok) next.delete(provider.id);
    else next.set(provider.id, failureReason(port, result.failure));
    sourceErrors.value = next;
}

/**
 * 还没回来的连接写入（地址、协议、认证、密钥）：协议检测要等它们写完，只测已保存的配置。鼠标从密钥框直接点“检测协议”时，失焦交出的
 * 密钥与检测几乎同时发出，服务端的检测不排在写队列里，不等就会读到旧密钥。
 */
const pendingWrites = new Set<Promise<unknown>>();
function tracked<T>(work: Promise<T>): Promise<T> {
    pendingWrites.add(work);
    void work.finally(() => pendingWrites.delete(work));
    return work;
}

async function setKey(provider: SnapshotProvider, value: string): Promise<void> {
    const result = await tracked(props.store.call("setKey", {provider: provider.id, value}));
    // `partially-applied` 也走通知：快照随后给出实际的密钥状态（service.md 输出 13）。
    if (!result.ok) report(text("subject.key", {provider: provider.name}), result.failure);
}

async function clearKey(provider: SnapshotProvider): Promise<void> {
    const result = await tracked(props.store.call("clearKey", {provider: provider.id}));
    if (!result.ok) report(text("subject.key", {provider: provider.name}), result.failure);
}

// ---- 用 ChatGPT 登录（settings-pages.md 输出 23）----
/** 浏览器没能打开授权页时的地址，按服务商；登录不再是“登录中”时去掉。 */
const loginLinks = ref(new Map<string, string>());
/** 退出登录没能向 OpenAI 确认注销时的说明，按服务商；再登录（本窗口或别处）、这家没了时去掉。 */
const loginNotices = ref(new Map<string, string>());
/** 发出、还没回来的登录或退出请求，按服务商：期间不再发同一家的（连点会发两次登录、多开一个作废的授权页）。 */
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
    // 拿到地址就打开；被拦下（浏览器拦了弹窗、没有系统浏览器）时把地址交给详情显示成链接。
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
// 状态在页面：换服务商、离开页面时取消在途的检测，结果不跨服务商留。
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
    // 点按钮前地址框里的草稿已经交出去了（失焦或点击时）：等它写完，检测读到的才是新地址。
    await Promise.allSettled([...pendingWrites]);
    if (controller.signal.aborted) return;
    const result = await props.store.call("detectApi", {provider: provider.id, ...(model === undefined ? {} : {model})}, {signal: controller.signal});
    if (controller.signal.aborted) return;
    detectController = null;
    detection.value = {provider: provider.id, state: result.ok ? {status: "done", detection: result.value} : {status: "failed", code: result.failure.code, reason: failureReason(port, result.failure)}};
}
async function adoptApi(provider: SnapshotProvider, api: NonNullable<ProviderPatch["api"]>, connection: string): Promise<void> {
    const result = await tracked(props.store.call("adoptApi", {provider: provider.id, api, connection}));
    // 检测之后配置变过：快照随之换了连接版本，结果块自己置灰并写“请重新检测”，不另发通知。
    if (!result.ok && result.failure.code !== "connection-changed") report(subjectOf(provider), result.failure);
}
watch(selected, stopDetect);
onBeforeUnmount(stopDetect);

// ---- 检测全部 ----
/**
 * 超过 `CHECK_CONFIRM_ABOVE` 个先确认：个数与“会产生真实调用”。只是会花费用、不是收不回的操作，所以确认是贴在“检测全部”按钮上的
 * 小浮层，不挡页面。确认的是这一份名单，检测的也是它。按钮在 `ProviderDetail` 里，浮层经 `anchor` 贴上去；是否要确认要先读完
 * 名单才知道，所以由这里的点击处理决定开不开，不是触发器自己切换。
 */
const checkConfirm = ref<{provider: string; name: string; models: readonly string[]} | null>(null);
/** 浮层里写的名单：收起时留着上一次的，退场动画里文字不变空。 */
const checkShown = ref<{provider: string; name: string; models: readonly string[]} | null>(null);
watch(checkConfirm, (value) => {
    if (value !== null) checkShown.value = value;
});
const checkAnchor = ref<HTMLElement | null>(null);
async function checkAll(provider: SnapshotProvider): Promise<void> {
    // 浮层开着时再点按钮是收起它。
    if (checkConfirm.value !== null) {
        checkConfirm.value = null;
        return;
    }
    const models = await props.store.checkTargets(provider.id);
    if (models.length <= CHECK_CONFIRM_ABOVE) {
        void props.store.checkAll(provider.id, models);
        return;
    }
    checkAnchor.value = within(provider.id, "[data-models-check-all]");
    if (checkAnchor.value === null) return;
    checkConfirm.value = {provider: provider.id, name: provider.name, models};
}
function confirmCheckAll(): void {
    const target = checkConfirm.value;
    checkConfirm.value = null;
    if (target === null) return;
    void props.store.checkAll(target.provider, target.models);
    void focusCheckButton(target.provider);
}
/** 浮层关上不还焦点：确认了模型区头上是“不测了”，收起了是“测一下全部”，都回到那里。 */
async function focusCheckButton(id: string): Promise<void> {
    await nextTick();
    within(id, "[data-models-cancel], [data-models-check-all]")?.focus();
}
watch(selected, () => {
    checkConfirm.value = null;
});

/** 模型行转回设置的形状（启用开关只改 `enabled`，其余照原样；服务端会去掉来源模型没改过的字段）。 */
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

// ---- 检测 ----
// 检测与取消都在数据模块里：离开页面不取消，回来还能取消，结果也还在（输出 8）。
/** 这家最近一次“没检成”的原因（不是模型的检测失败）。 */
function checkError(provider: SnapshotProvider): string {
    const failure = props.store.checkErrors.get(provider.id);
    return failure === undefined ? "" : text("check.notRun", {reason: failureReason(port, failure)});
}

// ---- 接上一家 ----
/**
 * 开着没有，只由这里记：接到一半时这家已经写进设置、出现在下面的名单里，不能拿“还没有服务商”当开着的条件，那样填到一半就被收走。
 * 一家都没有时（第一次打开、删掉了最后一家）自己打开，也不给“先不接”。
 */
const connecting = ref(false);
const connectView = computed(() => props.connect.view.value);
const mainBound = computed(() => (roles.value.find((role) => role.id === "main")?.model ?? null) !== null);
watch([snapshot, () => providers.value.length], ([now, count]) => {
    if (now !== null && count === 0) connecting.value = true;
}, {immediate: true});

const onModelPage = computed(() => connectView.value.page === "pick-model" || connectView.value.page === "all-models");
/**
 * 接通以后：主力已经有模型时不改它，接好就收起、展开新接上的这家；主力还空着时停在选模型那一页，用户点“开始用”绑上了才收起。
 */
watch([connecting, onModelPage, mainBound], ([open, picked, bound]) => {
    if (!open || !picked || !bound) return;
    const provider = connectView.value.connected?.provider;
    connecting.value = false;
    props.connect.reset();
    if (provider !== undefined) void openProvider(provider);
});

async function openConnect(): Promise<void> {
    // 上一次接到选模型就关了窗口、主力在别处绑好了：从头来。
    if (onModelPage.value && mainBound.value) props.connect.reset();
    // 名单收拢，这一段里只有“接上一家”开着。
    selected.value = NONE;
    connecting.value = true;
    await props.connect.load();
    await nextTick();
    page.value?.querySelector<HTMLElement>("[data-connect-page] input, [data-connect-provider], [data-connect-model]")?.focus();
}
/**
 * “别的接法”里的“ChatGPT 账号”（输出 23）：登录在详情里做，所以这里只建好这一家、展开它，焦点到登录按钮；添加过的直接展开那一家。
 * 模板表里没有 `chatgpt`（宿主没开登录）时那一行停用。
 */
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
        // 写入的返回可能早于快照：等这家出现再收起“接上一家”。
        const added = id;
        await untilProviders((list) => list.some((provider) => provider.id === added));
    }
    connecting.value = false;
    props.connect.reset();
    selected.value = id;
    await nextTick();
    await focusKeyOf(id);
}
async function leaveConnect(): Promise<void> {
    connecting.value = false;
    await nextTick();
    page.value?.querySelector<HTMLElement>("[data-provider-add]")?.focus();
}

const details = new Map<string, InstanceType<typeof ProviderDetail>>();
/** 等着聚焦密钥框的那家：展开之后详情要过一两次渲染才挂上（`Collapsible`），挂上时再聚焦。 */
let wantKey: string | null = null;
function keepDetail(id: string, detail: unknown): void {
    if (detail === null) {
        details.delete(id);
        return;
    }
    details.set(id, detail as InstanceType<typeof ProviderDetail>);
    if (wantKey === id) void focusKeyOf(id);
}
async function focusKeyOf(id: string): Promise<void> {
    const detail = details.get(id);
    wantKey = detail === undefined ? id : null;
    // 挂上的回调里父组件还没画完：过一拍再动它。
    await nextTick();
    await detail?.focusKey();
}

// ---- 编辑与手动添加 ----
const editTarget = ref<{readonly provider: string; readonly model: string | null} | null>(null);
const editProvider = computed(() => providers.value.find((provider) => provider.id === editTarget.value?.provider) ?? null);
const editModel = computed(() => (editProvider.value === null ? null : props.store.rowsOf(editProvider.value.id).rows.find((model) => model.id === editTarget.value?.model) ?? null));
const editRows = computed(() => (editProvider.value === null ? [] : props.store.rowsOf(editProvider.value.id).rows));
const editBusy = ref(false);
const editError = ref("");

// 编辑着的模型（或它的服务商）被别处删了：关掉对话框，不让它退化成“手动添加”。
watch([editProvider, editModel], ([provider, model]) => {
    if (editTarget.value === null) return;
    if (provider === null || (editTarget.value.model !== null && model === null)) editTarget.value = null;
});

const editWindow = ref<InstanceType<typeof ModelEditDialog> | null>(null);
/**
 * 窗口只有一个实例，同一时刻编辑一个模型（FloatingWindow.md 的“一个对象一个窗口”）：先把窗口提到最上；再点同一个模型不换；
 * 点了别的模型，当前草稿有改动就先问“放弃没保存的修改？”，答“放弃”才换（没有改动直接换）。
 */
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
    // 补窗口的保存让这一行不再缺窗口，要等行数据真的重读回来才成立：先记下要还焦点的行，由下面的 watch 等到再放。
    pendingFocus.value = {provider: provider.id, model: model.id, revision: provider.modelsRevision};
    editTarget.value = null;
}

/**
 * 保存后要把焦点还给的那一行。窗口随 `editTarget` 换 key 重建，不发 `closed`，打开窗口的“缺上下文窗口”按钮又会在这一行重读回来之后
 * 被摘掉，焦点两头都落到 body；所以不在保存返回时放，等行数据落定（`focusRowState`）再放到这一行的启用开关，那时开关才可用。
 * `revision` 是保存时这家的版本：版本没变说明重读还没开始，不能把重读前的旧行当成“还缺窗口”。
 */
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
    // 重读完了、这一行仍缺窗口（保存的没补上）：开关本就不可用，不再等。
    return !state.loading && provider.modelsRevision !== target.revision && state.revision === provider.modelsRevision ? "gone" : "waiting";
});
// 等的是“行已不缺窗口”这个状态，不是某个时刻：`flush: "post"` 保证 DOM 已按新行画完（按钮摘掉、开关可用），再看焦点。
watch(focusRowState, (state) => {
    const target = pendingFocus.value;
    if (state === "none" || state === "waiting" || target === null) return;
    pendingFocus.value = null;
    if (state === "gone") return;
    // 焦点还在页面别处的不动，只在落到 body 上时放到这一行的开关。
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    within(target.provider, `[data-model-row="${CSS.escape(target.model)}"] input[type="checkbox"]`)?.focus();
}, {flush: "post"});
// 换了对象（再开别的编辑窗口、选了别家）就不再替上一次的保存还焦点。
watch(selected, () => {
    pendingFocus.value = null;
});

// ---- 管理模型 ----
const managing = ref(false);
/** 窗口管理着的服务商（按 id：窗口开着时用户可以去选别家，窗口不跟着换）。 */
const manageId = ref<string | null>(null);
const manageProvider = computed(() => providers.value.find((provider) => provider.id === manageId.value) ?? null);
const manageWindow = ref<InstanceType<typeof ManageModelsDialog> | null>(null);
const candidates = ref<readonly ModelCandidate[] | null>(null);
const manageError = ref("");
const manageBusy = ref(false);
let manageToken = 0;

/** 候选是这家来源里的全部模型：在列表里的，加上可加的（移出过的、没加过的、类型不明的）。 */
async function loadCandidates(provider: SnapshotProvider): Promise<void> {
    const token = (manageToken += 1);
    candidates.value = null;
    manageError.value = "";
    await Promise.all([props.store.loadRows(provider.id, "listed"), props.store.loadRows(provider.id, "available")]);
    // 对话框关了或又发起了一次：迟到的结果丢掉（输出 10）。
    if (token !== manageToken || !managing.value) return;
    const failure = props.store.rowsOf(provider.id, "listed").failure ?? props.store.rowsOf(provider.id, "available").failure;
    // “完成”只提交相对打开时的改动：以这次读到的列表为准（打开前刚拉过列表、选用数据还没换过来时，旧的缓存会少几行）。
    manageOpenedWith.value = props.store.rowsOf(provider.id, "listed").rows.map((model) => model.id);
    if (failure !== null) manageError.value = failureReason(port, failure);
    else candidates.value = [...props.store.rowsOf(provider.id, "listed").rows, ...props.store.rowsOf(provider.id, "available").rows].map((model) => ({id: model.id, name: model.name, vision: model.vision, reasoning: model.reasoning, incomplete: model.status === "incomplete", unknown: model.kind === "unknown"}));
}

/** 打开“管理模型”时这家列表里的模型：“完成”只提交相对它的改动，打开期间别处加的模型不会被当成“要移出”。 */
const manageOpenedWith = ref<readonly string[]>([]);

/**
 * 窗口只有一个实例，同一时刻管理一家：先把窗口提到最上；再点同一家不换；点了别家，有没提交的加减就先问“放弃没保存的修改？”，
 * 答“放弃”才换（没有改动直接换）。
 */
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
// 管理着的服务商被别处删了：关掉窗口。
watch(manageProvider, (provider) => {
    if (managing.value && provider === null) managing.value = false;
});

async function applyManage(provider: SnapshotProvider, change: {add: ModelCandidate[]; remove: string[]}): Promise<void> {
    // 都是来源里的模型：设置里只记“在列表里、启用与否”，能力字段跟着来源走。缺上下文窗口的加入后停用，补上字段才能启用（输出 7）。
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
/**
 * 正在确认删除的那家：打开确认框时取定。确认框不能跟着“当前服务商”挂载——删掉之后当前项变了，确认框会在发出 `closed` 之前
 * 被卸掉，焦点就没人管了。
 */
const removing = ref(false);
/** 按 id 记：确认框开着时快照可能又来一份，对象身份就不作数了。 */
const removeId = ref<string | null>(null);
/** 确认框里写的那家：取最新的快照；这期间被别处删了时留着打开时的样子。 */
let removeOpenedWith: SnapshotProvider | null = null;
const removeTarget = computed(() => providers.value.find((provider) => provider.id === removeId.value) ?? (removeId.value === null ? null : removeOpenedWith));
/** 详情最下面的“去掉”（输出 12）。 */
function openRemove(id: string): void {
    const target = providers.value.find((provider) => provider.id === id) ?? null;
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

/**
 * 打开时定位（settings-pages.md 输出 18，对话的提示卡用）：`"add"` 打开“接上一家”；服务商 id 展开这家、聚焦密钥框。快照到了再取走；
 * 不认识的取走后忽略。
 */
watch([() => props.focus, snapshot], async ([focus, current]) => {
    if (focus === null || current === null) return;
    const target = props.takeFocus();
    // 取走之后再看能不能写：不能写时页面上的“接上一家”是停用的，这里也不替用户打开（取走免得等着的值留下来）。
    if (target === null || (target === "add" && disabled.value)) return;
    if (target === "add") {
        await openConnect();
        return;
    }
    if (!current.providers.some((provider) => provider.id === target)) return;
    selected.value = target;
    await nextTick();
    within(target, "[data-provider-toggle]")?.scrollIntoView({block: "nearest"});
    await focusKeyOf(target);
},{immediate: true, flush: "post"});

/**
 * 进行中的删除：交回删除后焦点去的地方，失败为 null（输出 12）：下一家那一行，没有时上一家，都没有时“接上一家”的第一个选项。
 * 确认框在“去掉”按下时就开始关闭，它的 `closed` 可能早于删除的结果，所以关闭的处理等这个 Promise。
 */
let removal: Promise<string | null> | null = null;

function removeProvider(): void {
    const provider = removeTarget.value;
    if (provider === null) return;
    const others = providers.value.filter((item) => item.id !== provider.id);
    const index = providers.value.findIndex((item) => item.id === provider.id);
    // 下一家（删掉后同一个位置上的那家），没有时上一家。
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
    const pending = removal;
    removal = null;
    removeId.value = null;
    removeOpenedWith = null;
    const target = pending === null ? null : await pending;
    // 取消或删除失败：焦点回到那家的“去掉”（确认框没有触发器，nb-ui 不替它归还焦点）；这期间收起了就到那一行。
    if (target === null) {
        await nextTick();
        if (removed !== undefined) (within(removed, "[data-provider-remove]") ?? within(removed, "[data-provider-toggle]"))?.focus();
        return;
    }
    // 删除的结果经快照事件回来，可能晚于写入返回：等这家从快照里消失、界面重画之后再移焦点。
    if (removed !== undefined) await untilProviders((list) => !list.some((provider) => provider.id === removed));
    if (target === "add") {
        await openConnect();
        return;
    }
    await nextTick();
    within(target, "[data-provider-toggle]")?.focus();
}
</script>

<template>
    <div ref="page" class="providers-page" data-models-providers-page>
        <p v-if="!store.available.value" class="providers-page__notice" role="status">{{ text("readOnly") }}</p>
        <p v-if="snapshot === null && store.available.value" class="providers-page__loading">{{ text("connection.key.loading") }}</p>
        <template v-else-if="snapshot !== null">
            <SettingsGroup v-if="connecting" :title="text('list.title')" bare>
                <ConnectPanel inline :leavable="providers.length > 0" :panel="connect" :chatgpt="chatgpt" @leave="leaveConnect" @sign-in="signInChatgpt" />
            </SettingsGroup>
            <SettingsGroup v-if="providers.length > 0" class="providers-page__list" :title="connecting ? null : text('list.title')">
                <template v-if="!connecting" #actions>
                    <Button size="sm" variant="ghost" data-provider-all @click="selected = selected === ALL ? NONE : ALL">{{ text(selected === ALL ? "list.back" : "list.all") }}</Button>
                    <Button size="sm" variant="secondary" icon-class="i-lucide-plus" :disabled="disabled" data-provider-add @click="openConnect">{{ text("list.add") }}</Button>
                </template>
                <div v-if="selected === ALL" class="providers-page__all">
                    <AllModelsView :providers="providers" :rows="allRows.rows" :loading="allRows.loading" :failures="allRows.failures" :checks="store.checks" :disabled="disabled" @edit="openEdit" @load="(id) => store.loadRows(id)" />
                </div>
                <template v-else>
                    <ProviderEntry v-for="provider in providers" :key="provider.id" :provider="provider" :open="selected === provider.id" :checks="store.checks" @toggle="toggle(provider.id)">
                        <ProviderDetail
                            :ref="(detail) => keepDetail(provider.id, detail)"
                            :provider="provider"
                            :rows="store.rowsOf(provider.id).rows"
                            :rows-loading="store.rowsOf(provider.id).loading"
                            :rows-failure="rowsFailureOf(provider)"
                            :template="templateOf(provider)"
                            :checks="store.checks"
                            :role-usage="roleUsage(provider)"
                            :disabled="disabled"
                            :reset-token="resetToken"
                            :check-error="checkError(provider)"
                            :check-run="store.checkRuns.get(provider.id) ?? null"
                            :detect="detectState(provider)"
                            :source-error="sourceErrors.get(provider.id) ?? ''"
                            :login-link="loginLinks.get(provider.id) ?? ''"
                            :login-notice="loginNotices.get(provider.id) ?? ''"
                            :login-busy="loginBusy.get(provider.id) ?? null"
                            @login="startLogin(provider)"
                            @cancel-login="cancelLogin(provider)"
                            @logout="logout(provider)"
                            @reload-rows="store.loadRows(provider.id)"
                            @set-key="(value) => setKey(provider, value)"
                            @clear-key="clearKey(provider)"
                            @update="(patch) => updateProvider(provider, patch)"
                            @toggle-model="(id, enabled) => toggleModel(provider, id, enabled)"
                            @check="(id) => store.check(provider.id, id)"
                            @check-all="checkAll(provider)"
                            @detect="(model) => detectApi(provider, model)"
                            @cancel-detect="stopDetect"
                            @adopt="(api, connection) => adoptApi(provider, api, connection)"
                            @cancel-checks="store.cancel(provider.id)"
                            @cancel-check="(id) => store.cancel(provider.id, id)"
                            @edit-model="(id) => void openEdit(provider.id, id)"
                            @add-model="void openEdit(provider.id, null)"
                            @manage="void openManage(provider)"
                            @refresh-source="refreshSource(provider)"
                            @remove="openRemove(provider.id)"
                        >
                            <template #identity>
                                <ProviderHeader
                                    :provider="provider"
                                    :taken-names="takenNamesBut(provider.id)"
                                    :builtin-keys="builtinKeys"
                                    :disabled="disabled"
                                    :icon-busy="iconBusy"
                                    :icon-error="iconError"
                                    :duplicating="duplicating"
                                    @rename="(name) => renameProvider(provider, name)"
                                    @set-icon="(icon) => setIcon(provider, icon)"
                                    @duplicate="duplicateProvider(provider)"
                                />
                            </template>
                        </ProviderDetail>
                    </ProviderEntry>
                </template>
            </SettingsGroup>
        </template>
        <ModelEditDialog
            v-if="editProvider !== null"
            ref="editWindow"
            :key="`${editTarget?.provider}/${editTarget?.model ?? ''}`"
            :open="editTarget !== null"
            :model="editModel"
            :taken-ids="editRows.map((model) => model.id)"
            :busy="editBusy"
            :error="editError"
            @update:open="(value) => { if (!value) editTarget = null; }"
            @save="saveModel"
        />
        <ManageModelsDialog
            v-if="manageProvider !== null"
            ref="manageWindow"
            :key="manageProvider.id"
            v-model:open="managing"
            :provider-name="manageProvider.name"
            :candidates="candidates"
            :current="manageOpenedWith"
            :role-usage="roleUsage(manageProvider)"
            :error="manageError"
            :busy="manageBusy"
            @done="(change) => applyManage(manageProvider!, change)"
        />
        <Popover
            v-if="checkShown !== null"
            :open="checkConfirm !== null"
            :anchor="checkAnchor"
            :label="text('models.confirmCheckAll.title', {count: String(checkShown.models.length), provider: checkShown.name})"
            align="end"
            @update:open="(value: boolean) => { if (!value) checkConfirm = null; }"
        >
            <div class="providers-page__check-confirm" data-check-all-confirm>
                <p class="providers-page__check-title">{{ text("models.confirmCheckAll.title", {count: String(checkShown.models.length), provider: checkShown.name}) }}</p>
                <p class="providers-page__check-description">{{ text("models.confirmCheckAll.description", {concurrency: String(CHECK_CONCURRENCY)}) }}</p>
                <Button size="sm" variant="primary" data-check-all-start @click="confirmCheckAll">{{ text("models.confirmCheckAll.action") }}</Button>
            </div>
        </Popover>
        <AlertDialog v-if="removeTarget !== null" v-model:open="removing" :title="text('remove.title', {name: removeTarget.name})" :description="removeDescription" :confirm-label="text('remove.confirm')" @confirm="removeProvider" @closed="onRemoveClosed" />
    </div>
</template>

<style scoped>
.providers-page {
    min-width: 0;
}

.providers-page__notice,
.providers-page__loading {
    margin: 0 0 var(--space-4);
    font-size: var(--text-sm);
    color: var(--text-muted);
}

/* 接着的时候名单紧跟在下面：两张卡片是同一段，比段与段的距离近。 */
.settings-group + .providers-page__list {
    margin-top: var(--space-5);
}

.providers-page__all {
    padding-block: var(--space-5);
}

/* 贴在“测一下全部”上的确认浮层：说明折行，按钮靠右。 */
.providers-page__check-confirm {
    display: flex;
    max-width: 320px;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-2);
}

.providers-page__check-title,
.providers-page__check-description {
    align-self: stretch;
    margin: 0;
    font-size: var(--text-sm);
}

.providers-page__check-title {
    font-weight: var(--weight-strong);
}

.providers-page__check-description {
    color: var(--text-muted);
}
</style>
