<script setup lang="ts">
/**
 * 设置窗口的“网络代理”页（同名 .md；docs/specs/network/egress.md 的“网络页”）。三项设置经传入的配置服务读写；选路说明、测试与
 * 在线目录的状态在数据模块里，这里只读状态、调方法。
 *
 * 动效：代理地址一行随方式出现与消失，经 `Collapsible`（高度与透明度，`--motion-move`）；路线图经代理时虚线往外走，不经时中间
 * 那一站让开；说明换内容时淡入淡出（`--motion-fast`）；按钮换文字时宽度不变（两种文字叠在同一格里）。
 */
import {Button, ChoiceGroup, Collapsible, Input, Switch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onMounted, onUnmounted, ref, useId, watch} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingDefinition, SettingsService} from "nbook/shared/settings";
import {settingsFailureRef} from "nbook/shared/settings-failure-text";
import {fullTime} from "nbook/shared/short-time";
import FailureDetail from "nbook/ui/failure/FailureDetail.vue";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";
import SettingsRow from "nbook/ui/settings/SettingsRow.vue";
import {remoteFailureText} from "nbook/web/failure-text";

import {isCustomProxyAddress} from "../../shared/contracts";
import type {EgressSummaryView} from "../../shared/contracts";
import {networkSettings} from "../../shared/settings";
import type {NetworkStore} from "../network-store";
import {useNetworkText} from "../text";

defineOptions({name: "NetworkPage"});

const props = defineProps<{
    store: NetworkStore;
    settings: SettingsService;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
}>();

const text = useNetworkText();
const port = useText();
const id = useId();
const {proxyMode, proxyUrl, catalogAutoUpdate} = networkSettings.settings;

onMounted(() => props.store.start());
// 离开页面不留一个在后台跑的测试。
onUnmounted(() => props.store.cancelTest());

const mode = computed(() => props.settings.get(proxyMode));
const url = computed(() => props.settings.get(proxyUrl));

/** 测试与更新目录这两次远程调用没做成的原因；本插件没有自己的业务失败码。 */
const failureText = (code: string): string => port.t(remoteFailureText(code));

/** 在途的写入：点“测试”时先等它（框里刚交出的地址要写完才测得到）。 */
let pending: Promise<unknown> = Promise.resolve();

/** 三项都只允许用户层，写用户层；失败交给窗口通知（主语是这一项的标题），交回是否写成。 */
async function write<T>(setting: SettingDefinition<T>, name: "proxyMode" | "proxyUrl" | "catalogAutoUpdate", value: T): Promise<boolean> {
    const run = props.settings.update(setting, value, {layer: "user"});
    pending = run;
    const result = await run;
    if (result.ok) return true;
    props.reportWriteFailure(text(`settings.${name}.title`), {reason: text("page.writeFailed", {reason: port.t(settingsFailureRef(result.code))}), detail: result.detail, uncertain: result.code === "unknown-outcome"});
    return false;
}

// 代理设置变了：重取说明，旧的测试结果不再说明现在的路。
watch([mode, url], () => {
    props.store.resetTest();
    void props.store.describe();
});

const modeOptions = computed(() => (["system", "custom", "direct"] as const).map((value) => ({value, label: text(`settings.proxyMode.choices.${value}.title`)})));

/** 用指针选的“自定义”：写进去后焦点进地址框。键盘用方向键换方式时不抢焦点（会打断接着按方向键）。 */
let pointerChoice = false;
const markPointer = (): void => {
    pointerChoice = true;
};
const focusUrl = (): void => document.querySelector<HTMLElement>("[data-network-url] input, input[data-network-url]")?.focus();
async function changeMode(value: "system" | "custom" | "direct"): Promise<void> {
    const byPointer = pointerChoice;
    pointerChoice = false;
    if (!(await write(proxyMode, "proxyMode", value))) return;
    if (value === "custom" && byPointer) {
        await nextTick();
        focusUrl();
    }
}

// ---- 代理地址 ----
/**
 * 框里的草稿。`urlEdited`：用户在框里改过、还没交出去。没改过时，别处改了地址（另一个窗口、设置文件）直接换成新值；改过时不打断，
 * 失焦或回车时交出。交出一次就清掉，回车之后紧接着失焦不再写第二次；写失败退回实际值。
 */
const urlDraft = ref(url.value);
const urlEdited = ref(false);
watch(url, (value) => {
    if (!urlEdited.value) urlDraft.value = value;
});
const urlProblem = ref("");
function editUrl(value: string): void {
    urlDraft.value = value;
    urlEdited.value = true;
}
function commitUrl(): void {
    if (!urlEdited.value) return;
    const value = urlDraft.value.trim();
    if (value !== "" && !isCustomProxyAddress(value)) {
        urlProblem.value = text("page.url.invalid");
        return;
    }
    urlProblem.value = "";
    urlEdited.value = false;
    if (value === url.value) {
        urlDraft.value = value;
        return;
    }
    void write(proxyUrl, "proxyUrl", value).then((ok) => {
        if (!ok && !urlEdited.value) urlDraft.value = url.value;
    });
}

// ---- 现在用的代理 ----
const sourceText = (summary: EgressSummaryView): string => {
    const source = summary.source;
    switch (source.kind) {
        case "env": return text("page.summary.sources.env", {name: source.name});
        case "system": return text("page.summary.sources.system", {name: text(`page.summary.systems.${source.name}`)});
        case "setting": return text("page.summary.sources.setting");
        case "none":
        case "direct":
        case "local": return "";
    }
};
/** 说明是旧设置下取的（改了方式、新的还没回来）时为 null：不拿它说现在。 */
const current = computed((): EgressSummaryView | null => {
    const state = props.store.summary.value;
    return state.status === "ready" && state.summary.mode === mode.value ? state.summary : null;
});
/**
 * 路线图下面的一句：现在用的代理与来源；系统没设、不走代理写直接连；自己填的地址还空着只提一句（刚选、还没填，不算错）；选不出路
 * 写原因；读不到写一句。旁路只在测试结果里说（“测试目标”是测试才有的概念）。
 */
const summaryLine = computed((): {tone: "info" | "muted" | "danger"; text: string} | null => {
    if (mode.value === "direct") return {tone: "muted", text: text("page.summary.direct")};
    if (mode.value === "custom" && url.value.trim() === "") return {tone: "muted", text: text("page.summary.empty")};
    const state = props.store.summary.value;
    if (state.status === "failed") return {tone: "muted", text: text("page.summary.failed")};
    const summary = current.value;
    if (summary === null) return {tone: "muted", text: text("page.summary.loading")};
    if (summary.error !== null) return {tone: "danger", text: text(`page.errors.${summary.error.code}`)};
    if (summary.route === "direct") return {tone: "muted", text: text("page.summary.none")};
    if (summary.origin === null) return null;
    return {tone: "info", text: text(summary.hasCredentials ? "page.summary.proxyCredentials" : "page.summary.proxy", {origin: summary.origin, source: sourceText(summary)})};
});
/** 路线图：经代理时中间那一站写代理的地址，不经时让开；还不知道、选不出时那一站空着，线停住。 */
const route = computed((): {readonly through: "proxy" | "direct" | "none"; readonly label: string} => {
    const summary = current.value;
    if (mode.value === "direct" || (summary !== null && summary.error === null && summary.route === "direct")) return {through: "direct", label: text("page.proxy.title")};
    if (mode.value === "custom" && url.value.trim() === "") return {through: "none", label: text("page.route.empty")};
    if (summary === null || summary.error !== null || summary.origin === null) return {through: "none", label: text("page.proxy.title")};
    return {through: "proxy", label: summary.origin.replace(/^https?:\/\//u, "")};
});

// ---- 测试代理 ----
const testing = computed(() => props.store.test.value.status === "running");
async function test(): Promise<void> {
    if (testing.value) {
        props.store.cancelTest();
        return;
    }
    commitUrl();
    if (urlProblem.value !== "") {
        focusUrl();
        return;
    }
    await pending;
    await props.store.runTest();
}
const testStatus = computed((): {tone: "info" | "success" | "danger" | "muted"; text: string} | null => {
    const state = props.store.test.value;
    if (state.status === "idle") return null;
    if (state.status === "running") return {tone: "muted", text: text("page.test.running")};
    if (state.status === "error") return {tone: "danger", text: text("page.test.notRun", {reason: failureText(state.code)})};
    const result = state.result;
    if (!result.ok) {
        if (result.reason === "proxy-unsupported" || result.reason === "proxy-invalid" || result.reason === "proxy-unreadable") return {tone: "danger", text: text(`page.errors.${result.reason}`)};
        return {tone: result.reason === "cancelled" ? "muted" : "danger", text: text(`page.test.failures.${result.reason}`, {status: String(result.status ?? "")})};
    }
    const values = {ip: result.ip ?? "?", ms: String(result.elapsedMs)};
    // 没走代理时不说“连接成功”：通的是直连，不是代理（docs/specs/network/egress.md）。
    if (result.summary.route === "bypassed") return {tone: "info", text: text("page.test.bypassed", values)};
    if (result.summary.route === "direct") return {tone: "info", text: text("page.test.direct", values)};
    return {tone: "success", text: result.ip === null ? text("page.test.okNoIp", values) : text("page.test.ok", values)};
});

/** 连不上时底层的报错原文，收在“详情”里。 */
const testDetail = computed(() => {
    const state = props.store.test.value;
    return state.status === "done" && !state.result.ok && state.result.reason === "unreachable" ? state.result.message : null;
});

// ---- 模型目录 ----
const catalog = computed(() => props.store.catalog.value);
const updateFailure = ref<string | null>(null);
const catalogDescription = computed(() => {
    const state = catalog.value;
    if (state === null) return text("page.update.unavailable");
    if (!state.enabled) return text("page.update.disabled");
    if (state.checkedAt === null || state.modelCount === null) return text("page.update.never");
    return text("page.update.checked", {time: fullTime(state.checkedAt, port.locale.value), count: state.modelCount.toLocaleString(port.locale.value)});
});
const updateStatus = computed((): string | null => {
    if (updateFailure.value !== null) return updateFailure.value;
    const error = catalog.value?.refreshing === false ? catalog.value.error : null;
    return error === null || error === undefined ? null : text(catalog.value?.checkedAt === null ? "page.update.failedBuiltin" : "page.update.failed", {reason: text(`page.update.reasons.${error.reason}`)});
});
const updating = computed(() => catalog.value?.refreshing === true);
const canUpdate = computed(() => catalog.value !== null && catalog.value.enabled);
/** 进行中不停用按钮（停用会让焦点掉到页面上），只是点了不理，读屏经 `aria-disabled` 知道。 */
async function update(): Promise<void> {
    if (updating.value || !canUpdate.value) return;
    updateFailure.value = null;
    const result = await props.store.refreshCatalog();
    if (!result.ok) updateFailure.value = text("page.update.notRun", {reason: failureText(result.code)});
}
</script>

<template>
    <div class="network-page" data-network-page>
        <SettingsRow :settings="settings" :setting="proxyMode" layer="user" variant="heading">
            <template #default="row">
                <ChoiceGroup
                    :model-value="row.value as string"
                    :options="modeOptions"
                    size="sm"
                    :aria-label="row.label"
                    :describedby="row.describedby"
                    :disabled="row.disabled || !writable"
                    data-network-mode
                    @pointerdown.capture="markPointer"
                    @update:model-value="(value) => changeMode(value as 'system' | 'custom' | 'direct')"
                />
            </template>
        </SettingsRow>
        <SettingsGroup>
            <div class="network-page__route-box">
                <!-- 一条路：这台电脑、代理、外面。不经代理时中间那一站让开，两段线接成实线。 -->
                <div class="network-page__route" :data-route="route.through" aria-hidden="true" data-network-route>
                    <span class="network-page__stop"><span class="network-page__tile"><i class="i-lucide-laptop"></i></span><b>{{ text("page.route.here") }}</b></span>
                    <span class="network-page__leg"></span>
                    <span class="network-page__stop network-page__stop--proxy"><span class="network-page__tile"><i class="i-lucide-shield-check"></i></span><b>{{ route.label }}</b></span>
                    <span class="network-page__leg"></span>
                    <span class="network-page__stop"><span class="network-page__tile"><i class="i-lucide-globe"></i></span><b>{{ text("page.route.outside") }}</b></span>
                </div>
                <Transition name="network-page-fade" mode="out-in">
                    <p
                        v-if="summaryLine !== null"
                        :key="summaryLine.text"
                        class="network-page__now"
                        :data-tone="summaryLine.tone"
                        data-network-summary
                    >{{ summaryLine.text }}</p>
                </Transition>
                <!-- 读屏：换了方式以后的说明（看得见的那一行随内容进出，常常不播）。 -->
                <span class="network-page__sr-only" role="status">{{ summaryLine?.text ?? "" }}</span>
            </div>
            <Collapsible :open="mode === 'custom'" class="network-page__address">
                <SettingsRow :settings="settings" :setting="proxyUrl" layer="user">
                    <template #default="row">
                        <Input
                            :id="row.id"
                            :model-value="urlDraft"
                            size="sm"
                            class="network-page__url"
                            :placeholder="text('page.url.placeholder')"
                            :disabled="row.disabled || !writable"
                            :invalid="urlProblem !== ''"
                            :aria-describedby="[row.describedby, urlProblem === '' ? null : `${id}-url-problem`].filter(Boolean).join(' ') || undefined"
                            data-network-url
                            @update:model-value="editUrl"
                            @focusout="commitUrl"
                            @keydown.enter="commitUrl"
                        />
                    </template>
                    <template v-if="urlProblem !== ''" #below>
                        <p :id="`${id}-url-problem`" class="network-page__line network-page__line--danger" role="alert" data-network-url-problem>
                            <span class="i-lucide-circle-alert network-page__icon" aria-hidden="true"></span>
                            <span>{{ urlProblem }}</span>
                        </p>
                    </template>
                </SettingsRow>
            </Collapsible>
            <div>
                <SettingsActionRow
                    v-slot="action"
                    :title="text('page.test.title')"
                    :status="testStatus?.text ?? null"
                    :tone="testStatus?.tone ?? 'info'"
                >
                    <Button
                        size="sm"
                        variant="secondary"
                        :aria-describedby="action.describedby"
                        data-network-test
                        :data-network-test-running="testing ? '' : undefined"
                        @click="test"
                    >
                        <span class="network-page__swap">
                            <span :class="{'network-page__swap-hidden': testing}">{{ text("page.test.action") }}</span>
                            <span :class="{'network-page__swap-hidden': !testing}">{{ text("page.test.cancel") }}</span>
                        </span>
                    </Button>
                </SettingsActionRow>
                <FailureDetail :detail="testDetail" align="start" />
            </div>
        </SettingsGroup>

        <SettingsGroup class="network-page__catalog" :title="text('page.catalog.title')">
            <SettingsRow v-slot="row" :settings="settings" :setting="catalogAutoUpdate" layer="user">
                <Switch
                    :id="row.id"
                    :model-value="row.value === true"
                    :disabled="row.disabled || !writable"
                    :aria-describedby="row.describedby"
                    data-network-auto-update
                    @update:model-value="(value: boolean) => write(catalogAutoUpdate, 'catalogAutoUpdate', value)"
                />
            </SettingsRow>
            <SettingsActionRow
                v-slot="action"
                :title="text('page.update.title')"
                :status="updateStatus"
                tone="muted"
            >
                <span class="network-page__when" data-network-catalog-when>{{ catalogDescription }}</span>
                <Button
                    size="sm"
                    variant="secondary"
                    :aria-describedby="action.describedby"
                    :aria-disabled="updating || !canUpdate ? 'true' : undefined"
                    :aria-busy="updating ? 'true' : undefined"
                    :disabled="!canUpdate"
                    data-network-update
                    :data-network-updating="updating ? '' : undefined"
                    @click="update"
                >
                    <span class="network-page__swap">
                        <span :class="{'network-page__swap-hidden': updating}">{{ text("page.update.action") }}</span>
                        <span :class="{'network-page__swap-hidden': !updating}">{{ text("page.update.running") }}</span>
                    </span>
                </Button>
            </SettingsActionRow>
        </SettingsGroup>
    </div>
</template>

<style scoped>
.network-page__catalog {
    margin-top: 28px;
}

.network-page__route-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding-block: 18px 12px;
}

.network-page__route {
    display: flex;
    width: 100%;
    max-width: 560px;
    align-items: center;
}

.network-page__stop {
    display: flex;
    width: 128px;
    flex: 0 1 auto;
    min-width: 0;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    transition-property: opacity, scale;
    transition-duration: var(--motion-move);
    transition-timing-function: var(--ease-layout);
}

.network-page__tile {
    display: grid;
    width: 40px;
    height: 40px;
    place-items: center;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
}

.network-page__tile i {
    width: 20px;
    height: 20px;
}

.network-page__stop--proxy .network-page__tile {
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
    color: var(--accent-main);
}

.network-page__stop b {
    max-width: 100%;
    overflow: hidden;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 经代理时是往外走的虚线，不经时是实线；22px 是两段虚线的长度，走完一段接得上。 */
.network-page__leg {
    min-width: 16px;
    height: 2px;
    flex: 1;
    margin-bottom: 24px;
    border-radius: 2px;
    background-image: repeating-linear-gradient(90deg, var(--accent-main) 0 6px, transparent 6px 11px);
    background-size: 22px 2px;
    animation: network-page-flow 1.1s linear infinite;
}

.network-page__route[data-route="direct"] .network-page__leg {
    background: var(--accent-main);
    animation: none;
}

.network-page__route[data-route="none"] .network-page__leg {
    opacity: 0.4;
    animation: none;
}

.network-page__route[data-route="direct"] .network-page__stop--proxy {
    opacity: 0.25;
    scale: 0.86;
}

@keyframes network-page-flow {
    to {
        background-position: 22px 0;
    }
}

@media (prefers-reduced-motion: reduce) {
    .network-page__leg {
        animation: none;
    }
}

.network-page__now {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
    text-align: center;
    user-select: text;
}

.network-page__now[data-tone="danger"] {
    color: var(--status-danger);
}

.network-page__when {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

/* 收起时行间的线也不留。 */
.network-page__address:not([data-state="open"]) {
    border-top-color: transparent;
}

/* 单行输入随行宽收窄（同设置窗口通用列表的单行输入）。 */
.network-page__url {
    width: min(280px, 100%);
}

/* 行下信息自己留出与上面的间距（SettingsRow 的 `below`）：收起时连间距一起收掉。 */
.network-page__line {
    padding-top: var(--space-3);
    user-select: text;
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    margin: 0;
}

.network-page__line--danger {
    color: var(--status-danger);
}

.network-page__icon {
    width: var(--text-sm);
    height: var(--text-sm);
    flex-shrink: 0;
    margin-top: 2px;
}

/* 两种文字叠在同一格里，格宽取宽的那个：换文字时按钮不变宽。 */
.network-page__swap {
    display: inline-grid;
}

.network-page__swap > span {
    grid-area: 1 / 1;
}

.network-page__swap-hidden {
    visibility: hidden;
}

.network-page-fade-enter-active,
.network-page-fade-leave-active {
    transition-property: opacity;
    transition-duration: var(--motion-fast);
    transition-timing-function: var(--ease-layout);
}

.network-page-fade-enter-from,
.network-page-fade-leave-to {
    opacity: 0;
}

.network-page__sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}
</style>
