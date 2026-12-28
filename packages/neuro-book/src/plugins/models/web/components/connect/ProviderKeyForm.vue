<script setup lang="ts">
import {computed, nextTick, ref} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import {guideOf} from "../../../shared/contracts";
import {useModelsText} from "../../text";
import ConnectFailureNote from "./ConnectFailureNote.vue";
import ConnectMore from "./ConnectMore.vue";
import {parseWindow} from "../../connect/format";
import {LOCAL_APPS, LOCAL_TARGET, RELAY_TARGET} from "../../connect/panel-state";
import type {ConnectPanelState, KeyDraft, LocalApp} from "../../connect/panel-state";

/**
 * 填密钥（同名 .md，connect.md 输出 4 到 6、10）：地区或本机软件、怎么拿到密钥的一句话、地址与密钥、失败说明、主按钮、“更多”。
 * 主按钮的字跟着进度与失败换（输出 6、10）；失败说明与“更多”都是原地展开的折叠区，不推挤上面的输入框。
 */
const props = defineProps<{
    panel: ConnectPanelState;
    name: string;
    /** 打开设置里的“服务商与模型”；已经在设置里、或宿主没有设置时不给。 */
    openSettings?: () => void;
}>();
const text = useModelsText();
const view = computed(() => props.panel.view.value);
const draft = computed(() => view.value.draft);
const target = computed(() => view.value.target ?? "");
const template = computed(() => view.value.templates.find((item) => item.id === target.value));
const guide = computed(() => guideOf(target.value));
const local = computed(() => target.value === LOCAL_TARGET);
const relay = computed(() => target.value === RELAY_TARGET);
const keyless = computed(() => local.value || template.value?.access === "keyless");
const reveal = ref(false);
const moreOpen = ref(false);
const keyInput = ref<HTMLInputElement | null>(null);
const urlInput = ref<HTMLInputElement | null>(null);

const regionOptions = computed(() => (template.value?.regions ?? []).map((region) => ({value: region.id, label: region.id === "cn" || region.id === "global" ? text(`connect.key.regions.${region.id}`) : region.id})));
const localOptions = (Object.keys(LOCAL_APPS) as LocalApp[]).map((id) => ({value: id, label: LOCAL_APPS[id].name}));
const keyUrl = computed(() => (draft.value.region === "global" ? guide.value?.keyUrlGlobal : undefined) ?? guide.value?.keyUrl ?? null);

/** 怎么拿到密钥：一句话说完，官网名是链接；没有资料的家用通用的一句，不猜网址。中转站没有这句。 */
const how = computed((): {readonly before: string; readonly link: {readonly href: string; readonly label: string} | null; readonly after: string} | null => {
    if (relay.value) return null;
    if (local.value) {
        const app = LOCAL_APPS[draft.value.local];
        if (app.download === null) return {before: text("connect.key.howLocalNoLink", {app: app.name}), link: null, after: ""};
        return split(text("connect.key.howLocal", {app: "\u0000"}), {href: app.download, label: app.name});
    }
    const site = guide.value?.site;
    if (site === undefined || keyUrl.value === null) return {before: text("connect.key.howGeneric", {name: props.name}), link: null, after: ""};
    const key = target.value === "google" ? "connect.key.howGoogle" : guide.value?.plan === true ? "connect.key.howPlan" : "connect.key.how";
    return split(text(key, {site: "\u0000"}), {href: keyUrl.value, label: site});
});
function split(sentence: string, link: {readonly href: string; readonly label: string}) {
    const [before = "", after = ""] = sentence.split("\u0000");
    return {before, link, after};
}

const ready = computed(() => {
    if (local.value || relay.value) {
        if (draft.value.url.trim() === "") return false;
        if (local.value) return true;
    }
    return keyless.value || draft.value.key.trim() !== "" || view.value.keySaved;
});
/** 正在问“一次能读多少”而还没填好：主按钮停用，点了也只会得到同一句。 */
const windowNeeded = computed(() => view.value.failure === "window" && parseWindow(draft.value.modelWindow) === null);
const working = computed(() => view.value.phase !== "idle");
const mainText = computed(() => {
    switch (view.value.phase) {
        case "connecting": return text("connect.key.connecting", {name: props.name});
        case "listed": return text("connect.key.listed", {count: view.value.count});
        case "checking": return text("connect.key.checking");
        case "idle": break;
    }
    const failure = view.value.failure;
    if (failure === null) return text("connect.key.join");
    if (failure === "network") return draft.value.proxyUrl.trim() === "" ? text("connect.failure.network.action") : text("connect.failure.network.proxyAction");
    return text(`connect.failure.${failure}.action`);
});

async function main(): Promise<void> {
    const failure = view.value.failure;
    if (failure === "auth") {
        props.panel.set("key", "");
        await nextTick();
        keyInput.value?.focus();
        return;
    }
    if (failure === "model") props.panel.set("modelName", "");
    if (failure === "network" && draft.value.proxyUrl.trim() !== "") props.panel.set("proxy", "custom");
    await props.panel.connect();
}
const set = (field: keyof KeyDraft, value: KeyDraft[keyof KeyDraft]): void => props.panel.set(field, value as never);

function onChoiceKeydown<T extends string>(event: KeyboardEvent, index: number, list: ReadonlyArray<{readonly value: T}>, pick: (value: T) => void): void {
    let next = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % list.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + list.length) % list.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = list.length - 1;
    if (next < 0) return;
    event.preventDefault();
    pick(list[next]!.value);
    const group = (event.currentTarget as HTMLElement | null)?.closest("[role='radiogroup']");
    group?.querySelectorAll<HTMLButtonElement>("[role='radio']")[next]?.focus();
}

defineExpose({
    /** 到填密钥页时焦点放在第一个空着的输入框（输出 9）。 */
    focusFirst(): void {
        const first = (local.value || relay.value) && draft.value.url.trim() === "" ? urlInput.value : keyless.value ? urlInput.value : keyInput.value;
        first?.focus({preventScroll: true});
    },
});
</script>

<template>
    <form class="keyform" data-connect-key-form @submit.prevent="ready && !working && !windowNeeded && main()">
        <div v-if="local" class="keyform__where">
            <div class="keyform__choices" role="radiogroup" :aria-label="text('connect.key.localApp')">
                <button
                    v-for="(option, index) in localOptions"
                    :key="option.value"
                    type="button"
                    role="radio"
                    class="keyform__choice nb-focus-ring"
                    :class="{'keyform__choice--active': draft.local === option.value}"
                    :aria-checked="draft.local === option.value ? 'true' : 'false'"
                    :tabindex="draft.local === option.value ? 0 : -1"
                    :data-label="option.label"
                    @click="set('local', option.value)"
                    @keydown="onChoiceKeydown($event, index, localOptions, (value) => set('local', value))"
                >{{ option.label }}</button>
            </div>
        </div>
        <div v-else-if="regionOptions.length > 0" class="keyform__where">
            <div class="keyform__choices" role="radiogroup" :aria-label="text('connect.key.region')">
                <button
                    v-for="(option, index) in regionOptions"
                    :key="option.value"
                    type="button"
                    role="radio"
                    class="keyform__choice nb-focus-ring"
                    :class="{'keyform__choice--active': (draft.region ?? '') === option.value}"
                    :aria-checked="(draft.region ?? '') === option.value ? 'true' : 'false'"
                    :tabindex="(draft.region ?? '') === option.value ? 0 : -1"
                    :data-label="option.label"
                    @click="set('region', option.value)"
                    @keydown="onChoiceKeydown($event, index, regionOptions, (value) => set('region', value))"
                >{{ option.label }}</button>
            </div>
        </div>
        <p v-if="how !== null" class="keyform__how">
            {{ how.before }}<a v-if="how.link !== null" class="keyform__link nb-focus-ring" :href="how.link.href" target="_blank" rel="noopener noreferrer" data-connect-key-link>{{ how.link.label }}<span class="i-lucide-arrow-up-right size-3" aria-hidden="true" /></a>{{ how.after }}
        </p>
        <div v-if="local || relay" class="keyform__field">
            <label class="keyform__label" for="connect-url">{{ local ? text("connect.key.localAddress") : text("connect.key.address") }}</label>
            <input id="connect-url" ref="urlInput" class="connect-field keyform__input" :value="draft.url" placeholder="https://" spellcheck="false" autocomplete="off" data-connect-url @input="set('url', ($event.target as HTMLInputElement).value)">
        </div>
        <div v-if="!local" class="keyform__field">
            <label class="keyform__label" for="connect-key">{{ text("connect.key.key") }}<span>{{ keyless ? text("connect.key.optional") : text("connect.key.localOnly") }}</span></label>
            <div class="keyform__secret">
                <input
                    id="connect-key"
                    ref="keyInput"
                    class="connect-field keyform__input"
                    :class="{'connect-field--bad': view.failure === 'auth'}"
                    :type="reveal ? 'text' : 'password'"
                    :value="draft.key"
                    :placeholder="view.keySaved ? text('connect.key.saved') : guide?.keyPrefix !== undefined ? `${guide.keyPrefix}…` : text('connect.key.paste')"
                    autocomplete="off"
                    spellcheck="false"
                    data-connect-key
                    @input="set('key', ($event.target as HTMLInputElement).value)"
                >
                <button type="button" class="connect-icon keyform__eye nb-focus-ring" :aria-label="reveal ? text('connect.key.hide') : text('connect.key.show')" :title="reveal ? text('connect.key.hide') : text('connect.key.show')" @click="reveal = !reveal">
                    <span :class="reveal ? 'i-lucide-eye-off' : 'i-lucide-eye'" class="size-4" aria-hidden="true" />
                </button>
            </div>
        </div>
        <div class="connect-fold" :class="{'connect-fold--open': view.failure !== null}" role="alert">
            <div>
                <ConnectFailureNote
                    v-if="view.failure !== null"
                    :failure="view.failure"
                    :raw="view.raw"
                    :name="name"
                    :regional="(template?.regions.length ?? 0) > 0"
                    :abroad="guide?.abroad === true || template?.group === 'international' || template?.group === 'gateway'"
                    :key-url="keyUrl"
                    :top-up-url="guide?.topUpUrl ?? null"
                    :local="local ? LOCAL_APPS[draft.local] : null"
                    :model="view.failure === 'window' ? draft.modelName || (view.failedModel ?? '') : view.failedModel ?? draft.modelName"
                    :proxy-url="draft.proxyUrl"
                    :incomplete="view.incomplete"
                    :model-window="draft.modelWindow"
                    @update:proxy-url="set('proxyUrl', $event)"
                    @update:model="set('modelName', $event)"
                    @update:model-window="set('modelWindow', $event)"
                />
            </div>
        </div>
        <Button type="submit" variant="primary" block class="keyform__main" :class="{'keyform__main--working': working}" :disabled="!ready || working || windowNeeded" :title="windowNeeded ? text('connect.failure.window.needed') : undefined" :aria-busy="working" data-connect-submit>
            <span v-if="working" class="i-lucide-loader-circle keyform__spin size-4" aria-hidden="true" />{{ mainText }}
        </Button>
        <div class="keyform__foot">
            <button type="button" class="keyform__more nb-focus-ring" :aria-expanded="moreOpen" aria-controls="connect-more" data-connect-more-toggle @click="moreOpen = !moreOpen">
                <span class="i-lucide-chevron-right keyform__chevron size-3.5" aria-hidden="true" />{{ text("connect.key.more") }}
            </button>
            <button v-if="props.openSettings !== undefined" type="button" class="keyform__more nb-focus-ring" data-connect-settings @click="props.openSettings()">
                <span class="i-lucide-settings-2 size-3.5" aria-hidden="true" />{{ text("connect.key.settings") }}
            </button>
        </div>
        <div id="connect-more" class="connect-fold" :class="{'connect-fold--open': moreOpen}" :inert="!moreOpen">
            <div>
                <ConnectMore
                    :draft="draft"
                    :own-address="local || relay"
                    :default-url="template?.regions.find((region) => region.id === draft.region)?.baseUrl ?? template?.routes[0]?.baseUrl ?? ''"
                    :api="draft.api ?? view.current.api"
                    :apis="view.current.apis"
                    :auth="draft.auth ?? view.current.auth"
                    :auto-add="draft.autoAdd ?? view.current.autoAdd"
                    :headers="draft.headers ?? view.current.headers"
                    :detect="view.detect"
                    @set="set"
                    @detect="panel.detect()"
                />
            </div>
        </div>
    </form>
</template>

<style scoped>
.keyform__where {
    margin-bottom: 14px;
}
/* 表单里定一个值（A 套浮纸小块）：无底槽、一个个分开的小块，选中浮起并带细强调描边。 */
.keyform__choices {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 2px;
}
.keyform__choice {
    display: inline-grid;
    height: var(--control-h-sm);
    align-content: center;
    justify-items: center;
    padding: 0 11px;
    border: 0;
    border-radius: 8px;
    background: var(--bg-sidebar);
    box-shadow: inset 0 0 0 var(--border-w) color-mix(in srgb, var(--divider) 78%, transparent);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}
.keyform__choice::after {
    content: attr(data-label);
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-weight: var(--weight-strong);
    pointer-events: none;
    user-select: none;
}
.keyform__choice:hover:not(.keyform__choice--active) {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}
.keyform__choice--active {
    background: var(--panel-surface);
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 0 0 var(--border-w) color-mix(in srgb, var(--accent-main) 38%, transparent), 0 2px 6px color-mix(in srgb, var(--shadow-color) 11%, transparent);
}
.keyform__how {
    margin: 2px 0 24px;
    line-height: 24px;
    color: var(--text-secondary);
    text-wrap: pretty;
}
.keyform__link {
    display: inline;
    border-radius: var(--radius-inline);
    color: var(--accent-text);
}
.keyform__link span {
    display: inline-block;
    margin-left: 2px;
    vertical-align: -1px;
}
.keyform__field + .keyform__field {
    margin-top: 14px;
}
.keyform__label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 6px;
    font-weight: 600;
    color: var(--text-main);
}
.keyform__label span {
    font-weight: 400;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.keyform__input {
    height: 38px;
}
.keyform__secret {
    position: relative;
}
.keyform__secret .keyform__input {
    padding-right: 42px;
}
.keyform__eye {
    position: absolute;
    top: 5px;
    right: 5px;
}
.keyform__main {
    height: 38px;
    margin-top: 16px;
    font-variant-numeric: tabular-nums;
}
.keyform__main--working:disabled {
    opacity: 1;
}
.keyform__spin {
    margin-right: 6px;
    animation: keyform-spin 0.9s linear infinite;
}
.keyform__foot {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    margin: 14px -8px 0;
}
.keyform__more {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 32px;
    padding: 0 10px 0 6px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.keyform__more:hover {
    background: var(--bg-hover);
}
.keyform__chevron {
    transition: transform var(--motion-move) var(--ease-layout);
}
.keyform__more[aria-expanded="true"] .keyform__chevron {
    transform: rotate(90deg);
}
@keyframes keyform-spin {
    to {
        transform: rotate(360deg);
    }
}
@media (prefers-reduced-motion: reduce) {
    .keyform__spin {
        animation-duration: 2.4s;
    }
}
</style>
